<?php

use App\Libraries\ObjectArchiveNames;
use CodeIgniter\Test\CIUnitTestCase;

/**
 * Matching the portal's object names to the archive's.
 *
 * @internal
 */
final class ObjectArchiveNamesTest extends CIUnitTestCase
{
    public function testKeyIgnoresSeparatorsCaseAndLeadingZeros(): void
    {
        $this->assertSame('M31', ObjectArchiveNames::key('M_31'));
        $this->assertSame('M31', ObjectArchiveNames::key('m 31'));
        $this->assertSame('M31', ObjectArchiveNames::key('M031'));
        $this->assertSame('NGC598', ObjectArchiveNames::key('NGC_0598'));
        $this->assertSame('SH2155', ObjectArchiveNames::key('Sh2-155'));
        $this->assertSame('2023IXF', ObjectArchiveNames::key('2023ixf'));
    }

    public function testExactNamesStayAndCloseOnesAreRenamed(): void
    {
        $plan = ObjectArchiveNames::plan(['M_31', 'M42', 'NGC_7000'], ['M_31', 'M_42', 'Comet']);

        $this->assertSame(['M_31'], $plan['same']);
        $this->assertSame(['M42' => 'M_42'], $plan['rename']);
        $this->assertSame(['NGC_7000'], $plan['missing']);
    }

    public function testSeveralArchiveNamesForOneObjectAreLeftToAPerson(): void
    {
        $plan = ObjectArchiveNames::plan(['M42'], ['M_42', 'M-42']);

        $this->assertSame(['M42' => ['M_42', 'M-42']], $plan['ambiguous']);
        $this->assertSame([], $plan['rename']);
    }

    public function testANameAnotherObjectHasIsAConflict(): void
    {
        // Both portal objects reduce to M42; the archive's name is already one of them
        $plan = ObjectArchiveNames::plan(['M42', 'M_42'], ['M_42']);

        $this->assertSame(['M_42'], $plan['same']);
        $this->assertSame(['M42' => 'M_42'], $plan['conflict']);
    }

    public function testTheMapWinsOverTheMatch(): void
    {
        $plan = ObjectArchiveNames::plan(['M42', 'Sh2_155'], ['M_42', 'M-42', 'Cave'], ['M42' => 'M-42', 'Sh2_155' => 'Cave']);

        $this->assertSame(['M42' => 'M-42', 'Sh2_155' => 'Cave'], $plan['rename']);
    }

    public function testTwoObjectsAreNeverRenamedToOneName(): void
    {
        $plan = ObjectArchiveNames::plan(['M42', 'M042'], ['M_42']);

        $this->assertSame(['M42' => 'M_42'], $plan['rename']);
        $this->assertSame(['M042' => 'M_42'], $plan['conflict']);
    }

    public function testACaseOnlyDifferenceIsARenameNotAConflict(): void
    {
        $plan = ObjectArchiveNames::plan(['m_31'], ['M_31']);

        $this->assertSame(['m_31' => 'M_31'], $plan['rename']);
        $this->assertSame([], $plan['conflict']);
    }

    public function testANameTheFormCantTakeIsNotRenamedTo(): void
    {
        $plan = ObjectArchiveNames::plan(['NGC_7000'], ['NGC 7000']);

        $this->assertSame(['NGC_7000' => 'NGC 7000'], $plan['invalid']);
        $this->assertSame([], $plan['rename']);
    }

    public function testValidNames(): void
    {
        $this->assertTrue(ObjectArchiveNames::isValidName('M_31'));
        $this->assertTrue(ObjectArchiveNames::isValidName('Haumea_(2003_EL61)'));
        $this->assertTrue(ObjectArchiveNames::isValidName('M1'));
        $this->assertFalse(ObjectArchiveNames::isValidName('M'));
        // The archive's name for frames without an object
        $this->assertFalse(ObjectArchiveNames::isValidName('_UNKNOWN'));
        $this->assertFalse(ObjectArchiveNames::isValidName('_unknown'));
        $this->assertFalse(ObjectArchiveNames::isValidName('NGC 7000'));
        $this->assertFalse(ObjectArchiveNames::isValidName('a/b_c'));
        $this->assertFalse(ObjectArchiveNames::isValidName(str_repeat('x', 41)));
    }
}
