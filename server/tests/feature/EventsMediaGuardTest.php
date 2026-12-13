<?php

use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Guards of the chunked gallery upload (`EventMedia`): every step needs a session and answers
 * 401 before touching the database or the disk.
 *
 * @internal
 */
final class EventsMediaGuardTest extends CIUnitTestCase
{
    use FeatureTestTrait;

    public function testMediaInitWithoutTokenReturns401(): void
    {
        $this->post('events/media/init/abc1234567890', [])->assertStatus(401);
    }

    public function testMediaChunkWithoutTokenReturns401(): void
    {
        $this->post('events/media/chunk/abc1234567890', [])->assertStatus(401);
    }

    public function testMediaFinalizeWithoutTokenReturns401(): void
    {
        $this->post('events/media/finalize/abc1234567890', [])->assertStatus(401);
    }

    public function testMediaCancelWithoutTokenReturns401(): void
    {
        $this->delete('events/media/abc1234567890', [])->assertStatus(401);
    }

    public function testMembersAndCheckinWithoutTokenReturn401(): void
    {
        $this->get('events/members/abc1234567890')->assertStatus(401);
        $this->get('events/checkin/abc1234567890')->assertStatus(401);
    }
}
