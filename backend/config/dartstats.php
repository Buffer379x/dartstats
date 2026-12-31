<?php

return [
    'version' => env('DARTSTATS_VERSION', '0.1.0'),
    'repository' => env('GITHUB_REPOSITORY') ?: 'Buffer379x/dartstats',
    // Only for tests of the update. Packages have to be signed wherever they come from.
    'downloads' => env('DARTSTATS_DOWNLOADS'),
    'token' => env('GITHUB_TOKEN'),
    'workflow' => env('GITHUB_DEPLOY_WORKFLOW', 'deploy.yml'),
];
