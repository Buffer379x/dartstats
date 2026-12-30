<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('players', function (Blueprint $t) {
            $t->uuid('id')->primary();
            $t->string('name');
            $t->foreignId('user_id')->nullable()->unique()->constrained('users')->nullOnDelete();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->dateTime('archived_at', 6)->nullable();
            $t->foreignUuid('merged_into_id')->nullable()->constrained('players');
        });
        Schema::create('player_claims', function (Blueprint $t) {
            $t->id();
            $t->foreignUuid('guest_id')->constrained('players');
            $t->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $t->string('status', 24);
            $t->dateTime('created_at', 6);
            $t->dateTime('decided_at', 6)->nullable();
            $t->foreignId('decided_by')->nullable()->constrained('users')->nullOnDelete();
        });
        Schema::create('invitations', function (Blueprint $t) {
            $t->id();
            $t->string('token_hash')->unique();
            $t->string('kind', 24);
            $t->string('role', 24);
            $t->foreignUuid('guest_player_id')->nullable()->constrained('players');
            $t->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->dateTime('created_at', 6);
            $t->dateTime('expires_at', 6)->index();
            $t->dateTime('used_at', 6)->nullable();
        });
        Schema::create('settings', function (Blueprint $t) {
            $t->string('key')->primary();
            $t->json('value');
        });
        Schema::create('matches', function (Blueprint $t) {
            $t->uuid('id')->primary();
            $t->string('fingerprint');
            $t->string('mode', 24);
            $t->string('context', 24);
            $t->json('config');
            $t->json('side_names');
            $t->string('status', 24);
            $t->unsignedInteger('version');
            $t->unsignedInteger('revision');
            $t->unsignedInteger('lease_epoch');
            $t->string('controller_device_id');
            $t->foreignId('controller_user_id')->nullable()->constrained('users')->nullOnDelete();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->unsignedInteger('winner_side')->nullable();
            $t->json('summary');
            $t->dateTime('started_at', 6);
            $t->dateTime('finished_at', 6)->nullable();
            $t->unsignedInteger('side_count');
            $t->index(['started_at', 'id']);
            $t->index(['created_by', 'started_at']);
            $t->index(['status', 'finished_at']);
        });
        Schema::create('match_participants', function (Blueprint $t) {
            $t->uuid('id')->primary();
            $t->foreignUuid('match_id')->constrained('matches')->cascadeOnDelete();
            $t->foreignUuid('player_id')->constrained('players');
            $t->unsignedInteger('side');
            $t->unsignedInteger('position');
            $t->string('consent', 24);
            $t->unique(['match_id', 'player_id']);
            $t->unique(['match_id', 'side', 'position']);
            $t->index(['player_id', 'consent']);
        });
        Schema::create('match_scorekeepers', function (Blueprint $t) {
            $t->id();
            $t->foreignUuid('match_id')->constrained('matches')->cascadeOnDelete();
            $t->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $t->unique(['match_id', 'user_id']);
        });
        Schema::create('match_events', function (Blueprint $t) {
            $t->id();
            $t->foreignUuid('match_id')->constrained('matches')->cascadeOnDelete();
            $t->unsignedInteger('seq');
            $t->uuid('event_id');
            $t->string('type', 24);
            $t->json('payload');
            $t->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $t->string('device_id');
            $t->dateTime('created_at', 6);
            $t->unique(['match_id', 'seq']);
            $t->unique(['match_id', 'event_id']);
        });
        Schema::create('match_results', function (Blueprint $t) {
            $t->id();
            $t->foreignUuid('match_id')->constrained('matches')->cascadeOnDelete();
            $t->foreignUuid('participant_id')->unique()->constrained('match_participants')->cascadeOnDelete();
            $t->boolean('won');
            $t->unsignedInteger('legs_won');
            $t->unsignedInteger('legs_lost');
            $t->unsignedInteger('sets_won');
            $t->unsignedInteger('sets_lost');
            $t->unsignedInteger('points');
            $t->unsignedInteger('darts');
        });
        Schema::create('match_visits', function (Blueprint $t) {
            $t->id();
            $t->foreignUuid('match_id')->constrained('matches')->cascadeOnDelete();
            $t->foreignUuid('participant_id')->constrained('match_participants')->cascadeOnDelete();
            $t->uuid('event_id');
            $t->unsignedInteger('side');
            $t->unsignedInteger('set_no');
            $t->unsignedInteger('leg_no');
            $t->unsignedInteger('round_no');
            $t->string('kind', 24);
            $t->json('darts')->nullable();
            $t->unsignedInteger('score');
            $t->unsignedInteger('marks')->nullable();
            $t->unsignedInteger('darts_thrown');
            $t->unsignedInteger('points_before');
            $t->unsignedInteger('points_after');
            $t->boolean('bust');
            $t->boolean('finish');
            $t->unsignedInteger('checkout')->nullable();
            $t->unsignedInteger('double_attempts')->nullable();
            $t->boolean('relevant');
            $t->unsignedInteger('won_leg_darts')->nullable();
            $t->index(['participant_id', 'match_id']);
        });
        Schema::create('match_darts', function (Blueprint $t) {
            $t->id();
            $t->foreignId('visit_id')->constrained('match_visits')->cascadeOnDelete();
            $t->string('code', 24);
            $t->unsignedInteger('points_before')->nullable();
            $t->boolean('attempt');
            $t->boolean('hit');
            $t->unsignedInteger('double_segment')->nullable();
        });
    }

    public function down(): void
    {
        foreach (['match_darts', 'match_visits', 'match_results', 'match_events', 'match_scorekeepers', 'match_participants', 'matches', 'settings', 'invitations', 'player_claims', 'players'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
