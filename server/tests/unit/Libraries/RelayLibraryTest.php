<?php

use App\Libraries\RelayLibrary;
use CodeIgniter\Test\CIUnitTestCase;

/**
 * Which channels of the relay board the site may switch: the listed devices only.
 * Channels 15 and 16 are the roof buttons (observatory/docs/safety.md).
 *
 * @internal
 */
final class RelayLibraryTest extends CIUnitTestCase
{
    public function testListedRelaysAreKnown(): void
    {
        $relay = new RelayLibrary();

        foreach ([0, 1, 2, 3, 6, 7] as $id) {
            $this->assertTrue($relay->isKnownRelay($id), "relay {$id}");
        }
    }

    public function testOtherChannelsOfTheBoardAreRefused(): void
    {
        $relay = new RelayLibrary();

        foreach ([-1, 4, 5, 8, 15, 16, 17] as $id) {
            $this->assertFalse($relay->isKnownRelay($id), "channel {$id}");
        }
    }
}
