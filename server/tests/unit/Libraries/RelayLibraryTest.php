<?php

use App\Libraries\RelayLibrary;
use CodeIgniter\Test\CIUnitTestCase;

/**
 * Which channels of the relay board the site may switch: the listed devices only.
 * Channel 2 (case #3) fed the old focuser; the new one runs on USB power, the channel is free.
 * Channels 15 and 16 are the roof buttons (observatory/docs/safety.md).
 *
 * @internal
 */
final class RelayLibraryTest extends CIUnitTestCase
{
    public function testListedRelaysAreKnown(): void
    {
        $relay = new RelayLibrary();

        foreach ([0, 1, 3, 6, 7] as $id) {
            $this->assertTrue($relay->isKnownRelay($id), "relay {$id}");
        }
    }

    public function testOtherChannelsOfTheBoardAreRefused(): void
    {
        $relay = new RelayLibrary();

        foreach ([-1, 2, 4, 5, 8, 15, 16, 17] as $id) {
            $this->assertFalse($relay->isKnownRelay($id), "channel {$id}");
        }
    }
}
