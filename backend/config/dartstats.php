<?php

return [
    'version' => env('DARTSTATS_VERSION', '0.1.0'),
    'repository' => env('GITHUB_REPOSITORY'),
    'token' => env('GITHUB_TOKEN'),
    'workflow' => env('GITHUB_DEPLOY_WORKFLOW', 'deploy.yml'),
];
