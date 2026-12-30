<?php

namespace App\Http\Controllers;

use App\Http\Access;
use App\Services\Backups;
use Symfony\Component\HttpFoundation\Response;

final class BackupController extends Controller
{
    public function __construct(private Backups $backups) {}

    /**
     * @return array<mixed>
     */
    public function index(): array
    {
        return $this->backups->all();
    }

    /**
     * @return array<mixed>
     */
    public function store(): array
    {
        return $this->backups->create('manual');
    }

    public function download(string $name): Response
    {
        Access::confirmed();

        return response()->download($this->backups->download($name), $name)->deleteFileAfterSend();
    }

    public function destroy(string $name): Response
    {
        Access::confirmed();
        unlink($this->backups->path($name));

        return response()->noContent();
    }
}
