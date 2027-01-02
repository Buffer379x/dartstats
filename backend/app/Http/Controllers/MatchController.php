<?php

namespace App\Http\Controllers;

use App\Http\ApiError;
use App\Http\Input;
use App\Models\User;
use App\Policies\MatchPolicy;
use App\Services\Boards;
use App\Services\Ghosts;
use App\Services\MatchData;
use App\Services\MatchWriter;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Pagination\Cursor;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

final class MatchController extends Controller
{
    const DEVICE = 'required|string|max:128';

    public function __construct(private MatchWriter $writer) {}

    private function get(string $id, bool $lock = false): \stdClass
    {
        $q = MatchPolicy::visible(Auth::user())->where('id', $id);
        if ($lock) {
            $q->lockForUpdate();
        }

        return $q->firstOrFail();
    }

    /**
     * @return array<mixed>
     */
    public function index(): array
    {
        $u = Auth::user();
        $q = MatchPolicy::visible($u);
        MatchData::filter($q, $u->profile()->id, true);
        $cursor = request()->query('cursor');
        if ($cursor) {
            try {
                $c = Cursor::fromEncoded($cursor);
                ApiError::ensure($c !== null && is_string($c->parameter('started_at')) && Str::isUuid($c->parameter('id')));
            } catch (\Throwable) {
                throw new ApiError;
            }
        }
        $page = $q->orderByDesc('started_at')->orderByDesc('id')->cursorPaginate(25);

        return ['data' => MatchData::page($page->items(), $u), 'nextCursor' => $page->nextCursor()?->encode()];
    }

    /**
     * What the account has started last, on whatever device, to start it once more. 204 if there is nothing.
     */
    public function last(): Response
    {
        $last = MatchData::lastSetup(Auth::user());

        return $last ? response()->json($last) : response()->noContent();
    }

    /**
     * Which of these matches still exist. A device asks for the copies it keeps.
     *
     * @return array<mixed>
     */
    public function known(): array
    {
        $ids = Input::read(['ids' => 'present|array|list|max:500', 'ids.*' => Input::UUID])['ids'];

        return MatchPolicy::visible(Auth::user())->whereIn('id', $ids)->pluck('id')->all();
    }

    /**
     * The same with the revision of each, so that a device can also renew the copies that are out of date.
     */
    public function revisions(): Response
    {
        $ids = Input::read(['ids' => 'present|array|list|max:500', 'ids.*' => Input::UUID])['ids'];

        return response()->json((object) MatchPolicy::visible(Auth::user())->whereIn('id', $ids)->pluck('revision', 'id')->all());
    }

    /**
     * @return array<mixed>
     */
    public function show(string $id): array
    {
        return MatchData::resource($this->get($id), Auth::user(), 'detail');
    }

    public function changes(string $id): Response
    {
        $m = $this->get($id);
        $d = Input::read(['version' => 'required|integer|min:0', 'revision' => 'required|integer|min:0']);
        if ((int) $d['revision'] === $m->revision && (int) $d['version'] === $m->version) {
            return response()->noContent();
        }

        return response()->json([
            'meta' => MatchData::resource($m, Auth::user()),
            'events' => MatchData::outputEvents(MatchData::events($id, (int) $d['version'])),
        ]);
    }

    /**
     * @return array<mixed>
     */
    public function store(): array
    {
        $d = Input::read([
            'id' => Input::UUID,
            'context' => 'required|string|in:match,training',
            'config' => 'required|array:mode,format,start,in,out,variant,rounds,hit,lives,numbers,targets,visits,program,attempts',
            'sides' => 'required|array|list|max:16',
            'sides.*' => 'array:name,members',
            'sides.*.name' => 'present|nullable|string|max:100',
            'sides.*.members' => 'required|array|list|max:8',
            'sides.*.members.*' => 'array:id,playerId',
            'sides.*.members.*.id' => Input::UUID.'|distinct:strict',
            'sides.*.members.*.playerId' => Input::UUID.'|distinct:strict',
            'startedAt' => 'required|string',
            'deviceId' => self::DEVICE,
            // From versions before 0.13.0, where players could gather with a code. Without effect.
            'lobby' => 'sometimes|required|string|max:32',
            'invite' => 'sometimes|required|boolean:strict',
            'remote' => 'sometimes|required|boolean:strict',
            'rematchOf' => 'sometimes|'.Input::UUID,
            'tournament' => 'sometimes|required|array:id,fixture',
            'tournament.id' => 'required_with:tournament|string|uuid|lowercase',
            'tournament.fixture' => 'required_with:tournament|string|max:16',
            'ghost' => 'sometimes|required|array:kind,legs',
            'ghost.kind' => 'required_with:ghost|string|in:'.implode(',', Ghosts::KINDS),
            'ghost.legs' => 'required_with:ghost|array|list|min:1|max:'.Ghosts::LEGS,
            'ghost.legs.*' => 'array:date,result,darts,visits',
            'ghost.legs.*.date' => 'required|string',
            'ghost.legs.*.result' => 'required|integer:strict|min:0',
            'ghost.legs.*.darts' => 'required|integer:strict|min:1',
            'ghost.legs.*.visits' => 'required|array|list|max:'.Ghosts::VISITS,
        ]);
        $u = Auth::user();
        $create = fn () => DB::transaction(function () use ($u, $d) {
            $m = $this->writer->create($u, $d);

            return [$m, MatchData::resource($m, $u, 'detail')];
        }, 3);
        try {
            [$m, $resource] = $create();
        } catch (UniqueConstraintViolationException) {
            [$m, $resource] = $create();
        }
        Boards::follow($u, $m);

        return $resource;
    }

    /**
     * @return array<mixed>
     */
    private function change(string $id, string $permission, \Closure $apply, string $view = 'meta'): array
    {
        return DB::transaction(function () use ($id, $permission, $apply, $view) {
            $m = $this->get($id, true);
            $u = Auth::user();
            if ($permission) {
                abort_unless(MatchPolicy::permissions($u, $m)[$permission], 403);
            }
            $apply($m, $u);

            return $view ? MatchData::resource($this->get($id), $u, $view) : [];
        }, 3);
    }

    /**
     * @return array<mixed>
     */
    public function append(string $id): array
    {
        return $this->change($id, 'score', function ($m, $u) {
            $d = Input::read([
                'deviceId' => self::DEVICE,
                'leaseEpoch' => 'required|integer:strict|min:1',
                'baseVersion' => 'required|integer:strict|min:0',
                'events' => 'required|array|list|max:500',
                'events.*' => 'array:id,type,payload,createdAt',
                'events.*.id' => Input::UUID,
                'events.*.type' => 'required|string|in:visit,undo,amend,stop',
                'events.*.payload' => 'present|array',
                'events.*.createdAt' => 'required|string',
            ]);
            $this->writer->append($m, $u, $d);
        });
    }

    /**
     * @return array<mixed>
     */
    public function claim(string $id): array
    {
        return $this->change($id, 'score', function ($m, $u) {
            $d = Input::read([
                'deviceId' => self::DEVICE,
                'version' => 'sometimes|required|integer:strict|min:0',
                'leaseEpoch' => 'sometimes|required|integer:strict|min:1',
            ]);
            ApiError::ensure($m->status !== 'aborted', 'match_closed', 409);
            ApiError::ensure(! MatchWriter::waits($m), 'match_waiting', 409);
            $this->writer->unchanged($m, $u, $d);
            DB::table('matches')->where('id', $m->id)->update([
                'lease_epoch' => $m->lease_epoch + 1,
                'controller_device_id' => $d['deviceId'],
                'controller_user_id' => $u->id,
                'revision' => $m->revision + 1,
            ]);
        }, 'detail');
    }

    /**
     * @return array<mixed>
     */
    public function abort(string $id): array
    {
        return $this->change($id, 'score', function ($m, $u) {
            abort_unless(MatchPolicy::hosts($u, $m), 403);
            $d = Input::read(['deviceId' => self::DEVICE, 'leaseEpoch' => 'required|integer:strict|min:1']);
            // Nobody can take it over while it waits, and there is nothing to lose yet.
            if (! MatchWriter::waits($m)) {
                $this->writer->lease($m, $u, $d);
            }
            ApiError::ensure($m->status === 'live', 'match_closed', 409);
            DB::table('matches')->where('id', $m->id)->update(['status' => 'aborted', 'waiting' => false, 'revision' => $m->revision + 1]);
            MatchWriter::giveUpRematch($m);
        });
    }

    /**
     * Somebody goes from the result to the home screen and takes the others with them. Only shortly after the end:
     * who looks at an old match leaves it alone.
     */
    public function close(string $id): Response
    {
        // Only the end they have seen. It may have been taken back in the meantime.
        ['version' => $version] = Input::read(['version' => 'required|integer:strict|min:0']);
        $this->change($id, 'score', function ($m) use ($version) {
            if ($version === $m->version && $m->remote && ! $m->closed && $m->status === 'finished' && $m->finished_at > now()->subHour()->format('Y-m-d H:i:s.u')) {
                DB::table('matches')->where('id', $m->id)->update(['closed' => true, 'revision' => $m->revision + 1]);
            }
        }, '');

        return response()->noContent();
    }

    public function destroy(string $id): Response
    {
        $this->change($id, 'manage', function ($m) {
            DB::table('match_messages')->where('match_id', $m->id)->delete();
            DB::table('matches')->where('id', $m->id)->delete();
            MatchWriter::giveUpRematch($m);
        }, '');

        return response()->noContent();
    }

    /**
     * @return array<mixed>
     */
    public function scorekeepers(string $id): array
    {
        return $this->change($id, 'manage', function () use ($id) {
            $ids = Input::read(['userIds' => 'present|array|list', 'userIds.*' => 'integer:strict|distinct|min:1'])['userIds'];
            ApiError::ensure(User::whereIn('id', $ids)->count() === count($ids));
            DB::table('match_scorekeepers')->where('match_id', $id)->delete();
            foreach ($ids as $user) {
                DB::table('match_scorekeepers')->insert(['match_id' => $id, 'user_id' => $user]);
            }
            DB::table('matches')->where('id', $id)->increment('revision');
        });
    }

    public function participation(string $id): Response
    {
        $this->change($id, '', function ($m, $u) {
            $d = Input::read(['consent' => 'required|string|in:accepted,declined']);
            $q = DB::table('match_participants')->where('match_id', $m->id)->where('player_id', $u->profile()->id);
            abort_unless($q->exists(), 403);
            $q->update($d);
            DB::table('matches')->where('id', $m->id)->increment('revision');
            if (MatchWriter::waits($m)) {
                $this->writer->answered($m, $d['consent'] === 'accepted');
            }
        }, '');

        return response()->noContent();
    }
}
