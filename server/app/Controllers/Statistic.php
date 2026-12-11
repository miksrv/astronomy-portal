<?php

namespace App\Controllers;

use App\Libraries\ObservatoryArchive;
use App\Models\EventsModel;
use App\Models\EventsUsersModel;
use App\Models\ObjectsModel;
use CodeIgniter\HTTP\ResponseInterface;

class Statistic extends BaseApiController
{
    /**
     * Returns aggregate stargazing statistics shared by the landing page and the
     * /stargazing section: the number of conducted events and the total number of
     * registered participants. The legacy-participants offset (events held before
     * the registration system existed) is added on the client.
     *
     * @return ResponseInterface
     */
    public function stargazing(): ResponseInterface
    {
        $eventsModel      = new EventsModel();
        $eventsUsersModel = new EventsUsersModel();

        return $this->respond([
            'events'  => $eventsModel->getConductedCount(),
            'members' => $eventsUsersModel->getTotalParticipants(),
        ]);
    }

    /**
     * The observatory's totals for the landing page: the catalog's objects that have light frames
     * in the archive, and those objects' frames and exposure (seconds) — the same figures the
     * catalog (`GET /objects`) adds up, an archive name matched without case. The archive's
     * answer is cached for a day (`ObservatoryArchive`).
     *
     * @return ResponseInterface
     */
    public function observatory(): ResponseInterface
    {
        $byName = [];

        foreach ((new ObservatoryArchive())->objects() as $name => $entry) {
            $byName[mb_strtolower((string) $name)] = $entry;
        }

        $names  = array_column((new ObjectsModel())->select('catalog_name')->asArray()->findAll(), 'catalog_name');
        $totals = ['objects' => 0, 'frames' => 0, 'exposure' => 0.0];

        foreach ($names as $name) {
            $statistic = $byName[mb_strtolower((string) $name)]['statistic'] ?? null;

            if (!empty($statistic['frames'])) {
                $totals['objects']++;
                $totals['frames']   += (int) $statistic['frames'];
                $totals['exposure'] += (float) $statistic['exposure'];
            }
        }

        return $this->respond($totals);
    }

    /**
     * Imaging statistics per observing night from the observatory's archive: total exposure,
     * frame count and the objects shot, the latest night first. A night runs from local noon to
     * the next local noon and is named after its evening. Optional `?period=MM-YYYY` narrows it
     * to a month. The archive's answer is cached for a day (`ObservatoryArchive`).
     *
     * @return ResponseInterface
     */
    public function telescope(): ResponseInterface
    {
        $period = (string) $this->request->getGet('period', FILTER_SANITIZE_SPECIAL_CHARS);
        $month  = null;

        if (preg_match('/^(\d{1,2})-(\d{4})$/', $period, $match) && checkdate((int) $match[1], 1, (int) $match[2])) {
            $month = sprintf('%04d-%02d', $match[2], $match[1]);
        }

        $items = [];

        foreach ((new ObservatoryArchive())->nights() as $night) {
            if ($month !== null && !str_starts_with($night['night'], $month)) {
                continue;
            }

            $items[] = [
                'telescope_date' => $night['night'],
                'total_exposure' => $night['exposure'],
                'frames_count'   => $night['frames'],
                'catalog_items'  => $night['objects'],
            ];
        }

        return $this->respond([
            'count' => count($items),
            'items' => $items,
        ]);
    }
}
