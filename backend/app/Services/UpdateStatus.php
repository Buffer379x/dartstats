<?php

namespace App\Services;

use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

final class UpdateStatus
{
    private const UNKNOWN = ['latest' => null, 'workflowRun' => null, 'checkedAt' => null, 'reason' => 'not_configured'];

    /**
     * @return array<mixed>
     */
    public static function installed(): array
    {
        $file = base_path('release.json');
        $data = is_readable($file) ? json_decode(file_get_contents($file), true) : null;

        return [
            'version' => $data['version'] ?? config('dartstats.version'),
            'commit' => $data['commit'] ?? null,
            'builtAt' => $data['builtAt'] ?? null,
        ];
    }

    /**
     * @return array<mixed>
     */
    private function deployments(): array
    {
        $file = storage_path('app/private/deployments.jsonl');
        $list = [];
        if (is_readable($file)) {
            foreach (new \SplFileObject($file) as $line) {
                $d = json_decode((string) $line, true);
                if (! is_array($d)
                    || ! is_string($d['version'] ?? null)
                    || ! is_string($d['at'] ?? null)
                    || ! in_array($d['action'] ?? null, ['deploy', 'rollback'], true)
                    || ! in_array($d['status'] ?? null, ['failed', 'success'], true)
                    || ! is_string($d['previous'] ?? '')
                    || ! is_string($d['message'] ?? '')) {
                    continue;
                }
                // A version from before 0.10.0 that was changed back to has noted this as an update.
                if (is_string($d['previous'] ?? null) && version_compare($d['version'], $d['previous'], '<')) {
                    $d['action'] = 'rollback';
                }
                array_unshift($list, Arr::only($d, ['version', 'previous', 'action', 'status', 'message', 'at']) + ['previous' => null, 'message' => null]);
                if (count($list) > 10) {
                    array_pop($list);
                }
            }
        }

        return $list;
    }

    /**
     * @return array<mixed>
     */
    public function get(bool $fresh = false): array
    {
        $installed = self::installed();
        $repo = config('dartstats.repository');
        $token = config('dartstats.token');
        $workflow = rawurlencode(config('dartstats.workflow'));
        $workflowUrl = $repo ? "https://github.com/$repo/actions/workflows/$workflow" : null;
        $remote = self::UNKNOWN;
        if ($repo) {
            $key = 'updates:'.hash('sha256', "$repo/$workflow/$token");
            try {
                if ($fresh) {
                    Cache::forget($key);
                }
                $remote = Cache::remember($key, 21600, fn () => $this->fetch($repo, $workflow, $token));
            } catch (\Throwable) {
                $remote['reason'] = 'unreachable';
            }
        }
        $state = 'unknown';
        if ($remote['latest']) {
            $normalize = fn ($v) => explode('+', ltrim($v, 'v'))[0];
            $state = version_compare($normalize($remote['latest']['version']), $normalize($installed['version']), '>') ? 'outdated' : 'current';
        }
        $switch = ReleaseSwitch::of(base_path());
        $canInstall = $switch !== null;
        $previous = Updater::previous($switch);
        $result = compact('installed', 'state', 'canInstall', 'previous', 'workflowUrl') + $remote + ['deployments' => $this->deployments()];

        return $this->redact($result, $token);
    }

    /**
     * @return array<mixed>
     */
    private function fetch(string $repo, string $workflow, ?string $token): array
    {
        $data = ['reason' => 'unreachable', 'checkedAt' => now()->toISOString()] + self::UNKNOWN;
        $get = fn ($path) => Http::acceptJson()
            ->when($token, fn ($http) => $http->withToken($token))
            ->withoutRedirecting()
            ->connectTimeout(2)
            ->timeout(4)
            ->get("https://api.github.com/repos/$repo/$path")
            ->throw()
            ->json();
        try {
            $r = $get('releases/latest');
            if (is_string($r['tag_name'] ?? null)
                && preg_match('/^v?\d+\.\d+\.\d+([+-].*)?$/D', $r['tag_name'])
                && is_string($r['published_at'] ?? null)
                && is_string($r['html_url'] ?? null)
                && is_string($r['body'] ?? '')) {
                $data['latest'] = [
                    'version' => ltrim($r['tag_name'], 'v'),
                    'publishedAt' => $r['published_at'],
                    'notes' => $r['body'] ?? '',
                    'url' => $r['html_url'],
                ];
                $data['reason'] = null;
            }
        } catch (\Throwable) {
        }
        try {
            $r = $get("actions/workflows/$workflow/runs?per_page=1")['workflow_runs'][0] ?? null;
            $at = $r['created_at'] ?? $r['updated_at'] ?? null;
            if (is_string($r['status'] ?? null) && is_string($r['html_url'] ?? null) && is_string($at) && is_string($r['conclusion'] ?? '')) {
                $data['workflowRun'] = ['status' => $r['status'], 'conclusion' => $r['conclusion'] ?? null, 'url' => $r['html_url'], 'at' => $at];
            }
        } catch (\Throwable) {
        }

        return $this->redact($data, $token);
    }

    /**
     * @param  array<mixed>  $data
     * @return array<mixed>
     */
    private function redact(array $data, ?string $token): array
    {
        if (! $token) {
            return $data;
        }
        array_walk_recursive($data, static function (&$value) use ($token): void {
            if (is_string($value)) {
                $value = str_replace($token, '[redacted]', $value);
            }
        });

        return $data;
    }
}
