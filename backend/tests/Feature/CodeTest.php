<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Codes;
use App\Services\Lobbies;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class CodeTest extends TestCase
{
    use RefreshDatabase;

    /** As in production: its keys and locks are rows with a limited length. */
    protected function setUp(): void
    {
        parent::setUp();
        config(['cache.default' => 'database']);
    }

    private function match(User ...$players): array
    {
        return [
            'id' => (string) Str::uuid(),
            'config' => ['mode' => 'x01', 'start' => 100, 'in' => 'straight', 'out' => 'double', 'format' => ['type' => 'first_to', 'legs' => 1, 'sets' => 1]],
            'sides' => array_map(fn ($u) => ['name' => null, 'members' => [['id' => (string) Str::uuid(), 'playerId' => $u->profile()->id]]], $players),
            'deviceId' => 'one',
            'startedAt' => now()->toISOString(),
            'context' => 'match',
        ];
    }

    private function as(User $user): static
    {
        return $this->flushSession()->actingAs($user);
    }

    private function anonymous(): static
    {
        $this->app['auth']->forgetGuards();

        return $this->flushSession();
    }

    public function test_players_gather_in_a_lobby_and_learn_which_match_it_is(): void
    {
        [$host, $guest, $late, $stranger] = User::factory(4)->create();
        $guest->forceFill(['settings' => ['consentMode' => 'confirm'] + $guest->settings])->save();
        $late->forceFill(['settings' => ['consentMode' => 'confirm'] + $late->settings])->save();
        $this->postJson('/api/v1/lobbies')->assertUnauthorized();
        $lobby = $this->as($host)->postJson('/api/v1/lobbies')->assertOk()->assertJsonPath('isHost', true)->assertJsonPath('players', [])->json();
        $this->assertStringEndsWith('/lobby#'.$lobby['code'], $lobby['url']);
        $url = '/api/v1/lobbies/'.$lobby['code'];
        // Typed by hand, with a gap and in small letters.
        $typed = '/api/v1/lobbies/'.strtolower(substr($lobby['code'], 0, 3).'-'.substr($lobby['code'], 3));
        $this->as($guest)->getJson($typed)->assertOk()->assertJsonPath('joined', false)->assertJsonPath('host', $host->profile()->name);
        $this->postJson($typed.'/join')->assertOk()->assertJsonPath('joined', true);
        $this->postJson($url.'/join')->assertOk()->assertJsonCount(1, 'players');
        $this->as($stranger)->postJson($url.'/join')->assertJsonCount(2, 'players');
        $this->postJson($url.'/leave')->assertNoContent();
        $this->getJson('/api/v1/lobbies/ZZZZZZ')->assertNotFound();
        $this->postJson('/api/v1/lobbies/'.str_repeat('Z', 300).'/join')->assertNotFound();

        $match = ['lobby' => $lobby['code']] + $this->match($host, $guest, $late);
        $this->as($host)->getJson($url)->assertJsonPath('players.0.playerId', $guest->profile()->id)->assertJsonCount(1, 'players');
        $this->postJson('/api/v1/matches', $match)->assertOk()
            ->assertJsonPath('sides.1.members.0.consent', 'accepted')
            ->assertJsonPath('sides.2.members.0.consent', 'pending');
        $this->as($guest)->getJson($url)->assertJsonPath('matchId', $match['id']);
        // Not in the line-up, so there is nothing to follow.
        $this->as($stranger)->getJson($url)->assertJsonPath('matchId', null);
        $this->postJson($url.'/join')->assertConflict()->assertJsonPath('code', 'lobby_closed');

        // For those who are in, a second tap changes nothing.
        $this->as($guest)->postJson($url.'/join')->assertOk()->assertJsonPath('matchId', $match['id']);
        // Too late to go, as the match counts already.
        $this->postJson($url.'/leave')->assertConflict()->assertJsonPath('code', 'lobby_closed');

        // The next lobby is another one, and this one still leads to its match.
        $next = $this->as($host)->postJson('/api/v1/lobbies')->assertJsonPath('players', [])->json('code');
        $this->assertNotSame($lobby['code'], $next);
        $this->as($guest)->getJson($url)->assertJsonPath('matchId', $match['id']);
    }

    public function test_joining_is_the_consent_to_one_match_of_the_host(): void
    {
        [$host, $other, $guest] = User::factory(3)->create();
        $guest->forceFill(['settings' => ['consentMode' => 'confirm'] + $guest->settings])->save();
        $code = $this->as($host)->postJson('/api/v1/lobbies')->json('code');
        $url = '/api/v1/lobbies/'.$code;
        $this->as($guest)->postJson($url.'/join')->assertOk();
        $consent = fn ($user, $match, $expected) => $this->as($user)->postJson('/api/v1/matches', $match)->assertOk()
            ->assertJsonPath('sides.1.members.0.consent', $expected);

        $consent($other, ['lobby' => $code] + $this->match($other, $guest), 'pending');
        $this->getJson($url)->assertJsonPath('started', false);
        $consent($host, $this->match($host, $guest), 'pending');
        $match = ['lobby' => $code] + $this->match($host, $guest);
        $consent($host, $match, 'accepted');
        // The answer got lost, so the same request comes again.
        $consent($host, $match, 'accepted');
        $consent($host, ['lobby' => $code] + $this->match($host, $guest), 'pending');
        $this->getJson($url)->assertJsonPath('matchId', $match['id']);
        $this->deleteJson('/api/v1/matches/'.$match['id'])->assertNoContent();
        $consent($host, $match, 'pending');
    }

    public function test_a_consent_stays_with_the_account_that_gave_it(): void
    {
        [$host, $guest, $disabled, $successor] = User::factory(4)->create();
        $successor->forceFill(['settings' => ['consentMode' => 'confirm'] + $successor->settings])->save();
        $profile = $guest->profile()->id;
        $code = $this->as($host)->postJson('/api/v1/lobbies')->json('code');
        $url = '/api/v1/lobbies/'.$code;
        $this->as($guest)->postJson($url.'/join')->assertOk();
        $this->as($disabled)->postJson($url.'/join')->assertJsonCount(2, 'players');
        $disabled->forceFill(['is_active' => false])->save();
        DB::table('players')->where('user_id', $successor->id)->delete();
        DB::table('players')->where('id', $profile)->update(['user_id' => $successor->id]);

        $this->as($host)->getJson($url)->assertJsonPath('players', []);
        $match = ['lobby' => $code] + $this->match($host, $successor->refresh());
        $this->assertSame($profile, $match['sides'][1]['members'][0]['playerId']);
        $this->postJson('/api/v1/matches', $match)->assertOk()->assertJsonPath('sides.1.members.0.consent', 'pending');
    }

    public function test_a_consent_is_used_up_only_together_with_the_match(): void
    {
        [$host, $guest] = User::factory(2)->create();
        $code = $this->as($host)->postJson('/api/v1/lobbies')->json('code');
        $url = '/api/v1/lobbies/'.$code;
        $this->as($guest)->postJson($url.'/join')->assertOk();
        try {
            DB::transaction(fn () => Lobbies::start($host, $code, fn () => (object) ['id' => 'x']) && throw new \RuntimeException);
            $this->fail();
        } catch (\RuntimeException) {
        }
        $this->getJson($url)->assertOk()->assertJsonPath('started', false)->assertJsonCount(1, 'players');
    }

    public function test_a_lobby_ends_with_its_host_and_its_time(): void
    {
        [$host, $other] = User::factory(2)->create();
        $url = '/api/v1/lobbies/'.$this->as($host)->postJson('/api/v1/lobbies')->json('code');
        $host->forceFill(['is_active' => false])->save();
        $this->as($other)->getJson($url)->assertNotFound();
        $host->forceFill(['is_active' => true])->save();
        $this->getJson($url)->assertOk();
        $this->travel(4)->hours();
        $this->getJson($url)->assertNotFound();
    }

    public function test_a_board_shows_names_and_score_without_signing_in_and_follows_the_next_match(): void
    {
        [$a, $b, $c] = User::factory(3)->create();
        $match = $this->match($a, $b);
        $this->as($a)->postJson('/api/v1/matches', $match)->assertOk();
        $this->as($c)->postJson('/api/v1/me/board', ['matchId' => $match['id']])->assertNotFound();
        $this->as($b)->postJson('/api/v1/me/board', ['matchId' => $match['id']])->assertForbidden();
        $this->as($a)->getJson('/api/v1/me/board')->assertNoContent();
        $board = $this->postJson('/api/v1/me/board', ['matchId' => $match['id']])->assertOk()->json();
        $this->assertStringEndsWith('/tv#'.$board['code'], $board['url']);
        $this->getJson('/api/v1/me/board')->assertJsonPath('code', $board['code']);
        $this->postJson('/api/v1/me/board', ['matchId' => $match['id']])->assertJsonPath('code', $board['code']);

        $view = fn (array $known = []) => $this->anonymous()->postJson('/api/v1/boards/view', ['code' => $board['code']] + $known);
        $first = $view()->assertOk()->assertJsonPath('match.id', $match['id'])->assertJsonPath('match.sides.0.members.0.name', $a->profile()->name)->json();
        $this->assertSame(['id', 'revision', 'version', 'config', 'status', 'sides'], array_keys($first['match']));
        $this->assertSame(['id', 'name'], array_keys($first['match']['sides'][0]['members'][0]));
        $this->assertStringNotContainsString($a->profile()->id, json_encode($first));
        $known = ['match' => $match['id'], 'revision' => $first['match']['revision'], 'version' => 0];
        $view($known)->assertNoContent();
        // The code opens this view and nothing else.
        $this->getJson('/api/v1/matches/'.$match['id'])->assertUnauthorized();

        $event = ['id' => (string) Str::uuid(), 'type' => 'visit', 'createdAt' => now()->toISOString(),
            'payload' => ['participant' => $match['sides'][0]['members'][0]['id'], 'kind' => 'total', 'total' => 60]];
        $this->as($a)->postJson('/api/v1/matches/'.$match['id'].'/events', ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => [$event]])->assertOk();
        $view($known)->assertOk()->assertJsonCount(1, 'events')->assertJsonPath('match.version', 1);

        $this->travel(1)->minutes();
        $next = $this->match($b, $a);
        $this->as($a)->postJson('/api/v1/matches', $next)->assertOk();
        $view(['match' => $match['id'], 'revision' => 2, 'version' => 1])->assertJsonPath('match.id', $next['id'])->assertJsonCount(0, 'events');
        // What others start stays theirs.
        $this->travel(1)->minutes();
        $this->as($b)->postJson('/api/v1/matches', $this->match($b, $a))->assertOk();
        $view()->assertJsonPath('match.id', $next['id']);

        $this->as($a)->deleteJson('/api/v1/me/board')->assertNoContent();
        $view()->assertNotFound();
    }

    public function test_a_board_shows_what_was_chosen_and_nothing_from_before(): void
    {
        $a = User::factory()->create();
        $share = fn ($match) => $this->as($a)->postJson('/api/v1/me/board', ['matchId' => $match['id']])->assertOk()->assertJsonPath('matchId', $match['id'])->json('code');
        $create = function ($match) use ($a) {
            $this->as($a)->postJson('/api/v1/matches', $match)->assertOk();

            return $match;
        };
        $first = $create($this->match($a));
        $this->travel(1)->hours();
        $second = $create($this->match($a));
        $this->travel(1)->hours();
        $offline = $this->match($a);
        $this->travel(5)->seconds();
        $code = $share($first);
        $view = fn () => $this->anonymous()->postJson('/api/v1/boards/view', ['code' => $code]);
        $view()->assertJsonPath('match.id', $first['id']);
        $create($offline);
        $view()->assertJsonPath('match.id', $first['id']);

        // Another one only when asked to, and under the same code.
        $this->as($a)->getJson('/api/v1/me/board')->assertJsonPath('matchId', $first['id']);
        $this->assertSame($code, $share($second));
        $view()->assertJsonPath('match.id', $second['id']);

        // What is left of a stopped one opens nothing.
        $entry = Cache::get("board:$code");
        $this->as($a)->deleteJson('/api/v1/me/board')->assertNoContent();
        Codes::save('board', $entry);
        $view()->assertNotFound();
        $this->assertNotSame($code, $share($first));
        $view()->assertNotFound();
    }

    public function test_a_board_ends_with_the_right_to_score_and_with_its_time(): void
    {
        [$a, $keeper] = User::factory(2)->create();
        $match = $this->match($a);
        $url = '/api/v1/matches/'.$match['id'];
        $this->as($a)->postJson('/api/v1/matches', $match)->assertOk();
        $this->putJson($url.'/scorekeepers', ['userIds' => [$keeper->id]])->assertOk();
        $code = $this->as($keeper)->postJson('/api/v1/me/board', ['matchId' => $match['id']])->assertOk()->json('code');
        $view = fn () => $this->anonymous()->postJson('/api/v1/boards/view', ['code' => $code]);
        $view()->assertJsonPath('match.id', $match['id']);
        $this->as($a)->putJson($url.'/scorekeepers', ['userIds' => []])->assertOk();
        $view()->assertOk()->assertJsonPath('match', null);
        DB::table('matches')->delete();
        $view()->assertOk()->assertJsonPath('match', null);
        $this->travel(25)->hours();
        $view()->assertNotFound();
    }

    public function test_codes_cannot_be_guessed_in_a_row(): void
    {
        for ($i = 0; $i < 20; $i++) {
            $this->postJson('/api/v1/boards/view', ['code' => 'AAAA-AAA'.$i % 10])->assertNotFound();
        }
        $this->postJson('/api/v1/boards/view', ['code' => 'AAAA-AAAA'])->assertTooManyRequests();
        $this->travel(61)->seconds();
        $this->postJson('/api/v1/boards/view', ['code' => 'AAAA-AAAA'])->assertNotFound();
    }
}
