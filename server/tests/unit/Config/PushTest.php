<?php

namespace Tests\Unit\Config;

use CodeIgniter\Test\CIUnitTestCase;
use Config\Push;

final class PushTest extends CIUnitTestCase
{
    public function testAcceptsEndpointsOfThePushServices(): void
    {
        $this->assertTrue(Push::isAllowedEndpoint('https://fcm.googleapis.com/fcm/send/abc:def'));
        $this->assertTrue(Push::isAllowedEndpoint('https://updates.push.services.mozilla.com/wpush/v2/gAAA'));
        $this->assertTrue(Push::isAllowedEndpoint('https://web.push.apple.com/QK1x'));
        $this->assertTrue(Push::isAllowedEndpoint('https://wns2-par02p.notify.windows.com/w/?token=x'));
    }

    public function testRefusesOtherHostsPortsAndSchemes(): void
    {
        $this->assertFalse(Push::isAllowedEndpoint('https://example.com/push'));
        $this->assertFalse(Push::isAllowedEndpoint('https://127.0.0.1/push'));
        $this->assertFalse(Push::isAllowedEndpoint('https://fcm.googleapis.com.evil.com/push'));
        $this->assertFalse(Push::isAllowedEndpoint('https://evilfcm.googleapis.com.example/push'));
        $this->assertFalse(Push::isAllowedEndpoint('https://fcm.googleapis.com:8443/push'));
        $this->assertFalse(Push::isAllowedEndpoint('https://user@fcm.googleapis.com/push'));
        $this->assertFalse(Push::isAllowedEndpoint('http://fcm.googleapis.com/push'));
        $this->assertFalse(Push::isAllowedEndpoint('not a url'));
    }
}
