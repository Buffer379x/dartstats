<?php

namespace App\Http\Controllers;

use App\Http\Access;
use App\Http\Input;
use App\Services\Backups;
use App\Services\Restore;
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

    /**
     * How the last one has ended, 204 if there was none.
     *
     * @return array<mixed>|Response
     */
    public function restored(): array|Response
    {
        return Restore::last() ?? response()->noContent();
    }

    /**
     * @return array<mixed>
     */
    public function code(): array
    {
        Access::confirmed();

        return ['file' => Restore::offerCode()];
    }

    public function restore(string $name, Restore $restore): Response
    {
        Access::confirmed();
        $d = Input::read(['code' => 'required|string|max:40']);
        Restore::useCode($d['code']);
        $restore->begin($name);
        Restore::dropCode();

        return response()->json(['name' => $name], 202);
    }

    public function destroy(string $name): Response
    {
        Access::confirmed();
        unlink($this->backups->path($name));

        return response()->noContent();
    }
}
