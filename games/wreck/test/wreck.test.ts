import { describe, expect, it } from 'vitest';
import { WRECK } from '../src/adventure.js';
import { ROOT_USER } from '@sigkill/machine';
import { validateObjectives } from '@sigkill/quest';
import { bootWreck, restoreWreck, coldOpen, epilogue } from '../src/world.js';
import type { BeatLine } from '@sigkill/quest';

/**
 * A completion beat, resolved against a world.
 *
 * `onComplete` may be a function now: an optional objective's beat asks
 * whether LUNA is awake rather than being gated behind an objective that
 * guarantees she is. Tests go through here so they read the beat the player
 * would actually get.
 */
function beatOf(
  objective: { readonly onComplete?: readonly BeatLine[] | ((w: never) => readonly BeatLine[]) },
  world: unknown = bootWreck().machine,
): readonly BeatLine[] {
  const lines = objective.onComplete;
  if (lines === undefined) return [];
  return typeof lines === 'function' ? lines(world as never) : lines;
}

/** A beat as plain text, art rows included, for asserting on what it says. */
function spoken(lines: readonly BeatLine[]): string {
  return lines.map((line) => (typeof line === 'string' ? line : line.art)).join('\n');
}

/** The cold open of a fresh boot. */
function opening(): string {
  return spoken(coldOpen(bootWreck().machine));
}
import { WRECK_OBJECTIVES, oxygenTarget } from '../src/objectives.js';

describe('Act I content', () => {
  it('is structurally sound', () => {
    expect(validateObjectives(WRECK_OBJECTIVES)).toEqual([]);
  });

  it('opens on an unbreathable ship with a refused scrubber', () => {
    const { machine } = bootWreck();
    expect(oxygenTarget(machine)).toBe(16);
    expect(machine.services.get('scrubber')?.state).not.toBe('active');
    expect(machine.services.get('reactor')?.state).toBe('active');
  });

  it('never names a help command in the cold open; ORACLE offers help in-world', () => {
    const text = opening();
    expect(text).not.toMatch(/\bhint\b/);
    expect(text).toContain('Ask me');
  });
});

/**
 * The test that keeps hints honest.
 *
 * Every bottom rung carries the literal command. Here each one is run against
 * a world sitting on exactly that step, and the step has to stop being
 * pending. A hint that has drifted out of date fails CI instead of stranding
 * somebody at two in the morning.
 */
describe('every command hint actually works', () => {
  for (const objective of WRECK_OBJECTIVES) {
    for (const [index, step] of objective.steps.entries()) {
      it(`${objective.id}/${step.id}`, async () => {
        const world = bootWreck();
        const { machine } = world;

        /*
         * Drive the world's own after-command hook, exactly as the host does.
         *
         * Without it this test is a slightly different game from the one
         * anybody plays: LUNA never arrives, and the tow never answers,
         * because both of those live on that seam rather than inside a
         * command. The `wait-for-it` step is the one that makes it visible --
         * `sleep` moves the clock and the hook is what reads it.
         */
        const run = async (command: string): Promise<string> => {
          const result = await machine.exec(command);
          machine.tick(1000);
          world.afterCommand();
          return result.stderr;
        };

        // Everything this objective is waiting on, by its own bottom rungs.
        for (const required of objective.requires ?? []) {
          const earlier = WRECK_OBJECTIVES.find((o) => o.id === required)!;
          for (const earlierStep of earlier.steps) {
            await run(earlierStep.rungs.find((r) => r.tier === 'command')!.command!);
          }
        }
        // Then the earlier steps of this one.
        for (const earlier of objective.steps.slice(0, index)) {
          const command = earlier.rungs.find((r) => r.tier === 'command')!.command!;
          expect(await run(command), `${earlier.id}`).toBe('');
        }

        expect(step.pending(machine), 'the step should still be pending here').toBe(true);

        const command = step.rungs.find((r) => r.tier === 'command')!.command!;
        expect(await run(command), `${command}`).toBe('');
        expect(step.pending(machine), `${command} did not clear ${step.id}`).toBe(false);
      });
    }
  }
});

/**
 * The bug that made Act I unfinishable, and the one that made it end in
 * silence. Both were content, both were found by playing rather than testing,
 * and both now have a test that would have caught them.
 */
describe('Act I can actually be finished', () => {
  it('tells the player the number on a cold boot, as the README promises', async () => {
    const { machine } = bootWreck();

    // This is the exact command the README and the first hint send them to,
    // before they have done anything else.
    const status = await machine.exec('systemctl status scrubber');
    expect(status.stdout).toContain('O2_TARGET=16');
    expect(status.stdout).toContain('19-23');
    expect(status.stdout).toContain('failed');
  });

  it('has the refusal in the boot log too, with the number', async () => {
    const { machine } = bootWreck();
    const log = (await machine.exec('grep O2 /var/log/boot.log')).stdout;
    expect(log).toContain('O2_TARGET=16');
    expect(log).toContain('19-23');
  });

  it('the README does not promise anything the ship will not say', async () => {
    const { machine } = bootWreck();
    const readme = (await machine.exec('cat README')).stdout;
    // Every command the note tells the player to run has to work from a
    // cold boot and tell them something.
    for (const cmd of ['systemctl status scrubber', 'ls /etc']) {
      expect(readme, `README should send them to: ${cmd}`).toContain(cmd);
      const r = await machine.exec(cmd);
      expect(r.code, `${cmd} should run`).toBeLessThan(4);
      expect(r.stdout.length, `${cmd} should say something`).toBeGreaterThan(0);
    }
  });

  it('reports the act finished only once every objective is done', async () => {
    const { machine, questbook, afterCommand } = bootWreck();
    expect(questbook.complete(machine)).toBe(false);

    // The act's spine, in the order a player meets it. Each line must leave
    // the act unfinished except the last, or an objective has stopped
    // mattering.
    const route = [
      "sed -i 's/^O2_TARGET=.*/O2_TARGET=21/' /etc/life_support.conf",
      'sudo systemctl start scrubber',
      'sudo systemctl enable scrubber',
      'sudo chmod +x /usr/local/bin/hull-check',
      'sudo systemctl start hull-monitor',
      'sudo systemctl enable hull-monitor',
      "sed -i 's/^SEALED=.*/SEALED=yes/' /etc/hull/c7.conf",
      'sudo pkill -9 atmo-purge',
      'sudo rm /var/lock/comms.lock',
      'sudo systemctl start comms',
      'echo CALLSIGN=NAV-7 > /var/spool/comms/out/distress.txt',
      'echo POSITION=KV-OUTER-9 >> /var/spool/comms/out/distress.txt',
      'echo SOULS_ABOARD=1 >> /var/spool/comms/out/distress.txt',
      // Writing the packet is not being answered. The last line is the wait,
      // and it is the only place in the act where time is the mechanism.
      'sleep 120',
    ];

    for (const [index, command] of route.entries()) {
      const r = await machine.exec(command);
      expect(r.stderr, `${command} -> ${r.stderr}`).toBe('');
      machine.tick(1000);
      afterCommand();
      const isLast = index === route.length - 1;
      expect(questbook.complete(machine), `after: ${command}`).toBe(isLast);
    }
  });

  /*
   * The point of making the discovery threads optional, asserted from both
   * sides: skipping them still ends the act, and doing them does not end it
   * any earlier. A side investigation that quietly gates the ending is the
   * bug this test exists to catch.
   */
  it('finishes the act without the optional threads, and is not rushed by them', async () => {
    const skipped = bootWreck();
    for (const command of [
      "sed -i 's/^O2_TARGET=.*/O2_TARGET=21/' /etc/life_support.conf",
      'sudo systemctl start scrubber',
      'sudo systemctl enable scrubber',
      'sudo chmod +x /usr/local/bin/hull-check',
      'sudo systemctl start hull-monitor',
      'sudo systemctl enable hull-monitor',
      "sed -i 's/^SEALED=.*/SEALED=yes/' /etc/hull/c7.conf",
      'sudo pkill -9 atmo-purge',
      'sudo rm /var/lock/comms.lock',
      'sudo systemctl start comms',
      'echo CALLSIGN=NAV-7 > /var/spool/comms/out/distress.txt',
      'echo POSITION=KV-OUTER-9 >> /var/spool/comms/out/distress.txt',
      'echo SOULS_ABOARD=1 >> /var/spool/comms/out/distress.txt',
      'sleep 120',
    ]) {
      expect((await skipped.machine.exec(command)).stderr, command).toBe('');
      skipped.machine.tick(1000);
      skipped.afterCommand();
    }
    expect(skipped.questbook.complete(skipped.machine)).toBe(true);
    const open = skipped.questbook.status(skipped.machine).filter((row) => !row.done);
    expect(open.length).toBeGreaterThan(0);
    expect(open.every((row) => row.optional)).toBe(true);

    // And the other way: the optional work alone never closes the act.
    const only = bootWreck();
    await only.machine.exec('sudo chmod +x /usr/local/bin/hull-check');
    await only.machine.exec('sudo systemctl start hull-monitor');
    await only.machine.exec(
      "grep -i '^Heading:' /home/bowen/pod-manifest.txt > /home/dewitt/logs/bowen-heading.txt",
    );
    await only.machine.exec('ls -l /opt/luna > /home/dewitt/logs/luna-v43-link.txt');
    expect(only.questbook.complete(only.machine)).toBe(false);
  });

  it('a save that has started the scrubber still refuses a bad target after restore', async () => {
    const live = bootWreck();
    await live.machine.exec("sed -i 's/^O2_TARGET=.*/O2_TARGET=21/' /etc/life_support.conf");
    await live.machine.exec('sudo systemctl start scrubber');
    live.questbook.hint(live.machine);

    const saved = restoreWreck({
      machine: live.machine.snapshot(),
      quest: live.questbook.snapshot(),
    });

    expect(saved.machine.services.get('scrubber')?.state).toBe('active');
    expect(saved.questbook.hintsTaken).toBe(1);

    await saved.machine.exec('sudo systemctl stop scrubber');
    await saved.machine.exec("sed -i 's/^O2_TARGET=.*/O2_TARGET=16/' /etc/life_support.conf");
    const start = await saved.machine.exec('sudo systemctl start scrubber');
    expect(start.stderr).toContain('19-23');
  });

  it('migrates legacy sudoers on restore so dewitt can still sudo', async () => {
    const live = bootWreck();
    live.machine.vfs.writeText(
      '/etc/sudoers',
      [
        '# NAV-7 privilege policy',
        'root      ALL=(ALL) ALL',
        'survivor  ALL=(ALL) ALL',
        '',
      ].join('\n'),
      ROOT_USER,
    );

    const restored = restoreWreck({
      machine: live.machine.snapshot(),
      quest: live.questbook.snapshot(),
    });

    const sudoers = restored.machine.vfs.readText('/etc/sudoers', ROOT_USER);
    // The grant, not the column width: the migrated line is spaced to match
    // the seeded file so a migrated save and a fresh one read the same.
    expect(sudoers).toMatch(/^dewitt\s+ALL=\(ALL\) ALL$/m);
    const canSudo = await restored.machine.exec('sudo true');
    expect(canSudo.stderr).toBe('');
    expect(canSudo.code).toBe(0);
  });

  /**
   * The playthrough that found every content bug so far.
   *
   * It follows only what the world itself says -- the note, the boot log, the
   * unit status, Vasquez's own history -- and never types `hint`. If this
   * passes, Act I is finishable by somebody who reads. If it fails, the
   * writing is wrong, whatever the unit tests say.
   */
  it('can be played end to end without ever asking for a hint', async () => {
    const { machine, questbook, afterCommand } = bootWreck();

    // Puzzle one: the ship names the number it objects to.
    expect((await machine.exec('cat README')).stdout).toContain('systemctl status scrubber');
    expect((await machine.exec('systemctl status scrubber')).stdout).toContain('O2_TARGET=16');
    await machine.exec("sed -i 's/^O2_TARGET=.*/O2_TARGET=21/' /etc/life_support.conf");
    await machine.exec('sudo systemctl start scrubber');
    expect(machine.services.get('scrubber')?.state).toBe('active');

    // Puzzle two: Vasquez's own notes explain start versus enable.
    expect((await machine.exec('cat /home/vasquez/notes/scrubber-notes.txt')).stdout)
      .toContain('systemctl enable scrubber');
    await machine.exec('sudo systemctl enable scrubber');

    // Puzzle three: a second unit was failing the whole time, and says why.
    const failed = await machine.exec('systemctl --failed');
    expect(failed.stdout).toContain('hull-monitor');
    const why = await machine.exec('systemctl status hull-monitor');
    expect(why.stdout).toContain('/usr/local/bin/hull-check');
    expect(why.stdout).toContain('Permission denied');
    // And `ls -l` is where the missing bit is visible.
    expect((await machine.exec('ls -l /usr/local/bin/hull-check')).stdout).toMatch(/^-rw-r--r--/);
    await machine.exec('sudo chmod +x /usr/local/bin/hull-check');
    expect((await machine.exec('ls -l /usr/local/bin/hull-check')).stdout).toMatch(/^-rwxr-xr-x/);
    await machine.exec('sudo systemctl start hull-monitor');
    await machine.exec('sudo systemctl enable hull-monitor');
    expect(machine.services.get('hull-monitor')?.state).toBe('active');

    // Puzzle four: the log names the compartment, and only search finds it.
    const drops = await machine.exec('grep PRESSURE_DROP /var/log/hull.log');
    expect(drops.stdout).toContain('C7');
    const tally = await machine.exec(
      "grep PRESSURE_DROP /var/log/hull.log | cut -d' ' -f2 | sort | uniq -c",
    );
    expect(tally.stderr).toBe('');
    expect(tally.stdout).toContain('C7');
    // And the fix Vasquez wrote for herself works, mode bits and all.
    expect((await machine.exec('sudo chmod +x /home/vasquez/notes/seal.sh')).stderr).toBe('');
    const seal = await machine.exec('sudo /home/vasquez/notes/seal.sh c7');
    expect(seal.stderr, seal.stderr).toBe('');
    expect(seal.stdout).toContain('SEALED=yes');

    // Puzzle five: a process nobody started, which will not take a hint.
    const running = await machine.exec('ps -ef');
    expect(running.stdout).toContain('/usr/sbin/atmo-purge');
    const pid = /^\S+\s+(\d+).*atmo-purge/m.exec(running.stdout)?.[1];
    expect(pid, running.stdout).toBeDefined();

    // SIGTERM is a request, and this one declines it -- silently, exit 0.
    const asked = await machine.exec(`sudo kill ${pid}`);
    expect(asked.code).toBe(0);
    expect(asked.stderr).toBe('');
    expect((await machine.exec('ps -ef')).stdout).toContain('atmo-purge');
    // It said so in its own log, which is the only place it is written down.
    expect((await machine.exec('tail -2 /var/log/purge.log')).stdout).toContain('SIGTERM');
    expect(questbook.complete(machine)).toBe(false);

    // SIGKILL is not a request.
    expect((await machine.exec(`sudo kill -9 ${pid}`)).stderr).toBe('');
    expect((await machine.exec('ps -ef')).stdout).not.toContain('atmo-purge');

    /*
     * Puzzle six: a lock is a claim, not a fact.
     *
     * The unit names the pid it is waiting on, `ps` says that pid does not
     * exist, and the note outlived its author. Followed only by what the ship
     * says -- no hint has been taken and none is going to be.
     */
    const comms = await machine.exec('systemctl status comms');
    expect(comms.stdout).toContain('204');
    expect(comms.stdout).toContain('/var/lock/comms.lock');
    expect((await machine.exec('cat /var/lock/comms.lock')).stdout).toContain('PID=204');
    expect((await machine.exec('ps -ef')).stdout).not.toMatch(/^\S+\s+204\s/m);
    expect((await machine.exec('sudo rm /var/lock/comms.lock')).stderr).toBe('');
    expect((await machine.exec('sudo systemctl start comms')).stderr).toBe('');
    expect(machine.services.get('comms')?.state).toBe('active');

    /*
     * Puzzle seven: three facts out of three files, assembled by hand.
     *
     * Deliberately not the hint's route -- this is `cat` and an editor-free
     * heredoc-free append, which is what somebody reading the spool README
     * for the first time actually types.
     */
    const spool = await machine.exec('cat /var/spool/comms/README');
    expect(spool.stdout).toContain('CALLSIGN');
    expect((await machine.exec('cat /etc/ship-id')).stdout).toContain('NAV-7');
    expect((await machine.exec('cat /etc/nav/last-fix.txt')).stdout).toContain('KV-OUTER-9');
    for (const line of ['CALLSIGN=NAV-7', 'POSITION=KV-OUTER-9', 'SOULS_ABOARD=1']) {
      const append = await machine.exec(`echo ${line} >> /var/spool/comms/out/distress.txt`);
      expect(append.stderr, line).toBe('');
    }
    expect(questbook.complete(machine)).toBe(false);

    // It goes out on the next turn, and the answer comes back on a later one.
    machine.tick(1000);
    afterCommand();
    machine.tick(5000);
    afterCommand();
    expect((await machine.exec('cat /var/spool/comms/in/reply.txt')).stdout).toContain('ELLEN MAY');

    expect(questbook.complete(machine)).toBe(true);
    expect(questbook.hintsTaken).toBe(0);
  });

  it('has an ending to play, in ORACLE\'s voice', () => {
    const ending = epilogue(bootWreck().machine);
    expect(ending.length).toBeGreaterThan(10);
    const text = spoken(ending);
    expect(text).toContain('ORACLE:');
    expect(text).toContain('END OF CHAPTER ONE');
    // It closes on the thing the act was for: somebody is coming.
    expect(text).toContain('ELLEN MAY');
  });
});

describe('the ladder follows the player, not a script', () => {
  // The line the first rung walks: telling the player how to *diagnose* is not
  // a spoiler and is the whole lesson; telling them the fix ends the puzzle.
  it('opens by handing over a diagnostic, not the fix', async () => {
    const { machine } = bootWreck();
    const r = await machine.exec('hint');

    expect(r.stdout).toContain('refused');
    expect(r.stdout).toContain('systemctl status scrubber');

    expect(r.stdout).not.toContain('life_support.conf');
    expect(r.stdout).not.toContain('O2_TARGET');
    // 'sed' on its own matches the word "refused"; the command is what matters.
    expect(r.stdout).not.toContain('sed -i');
    expect(r.stdout).not.toContain('=21');
  });

  it('gives a command the player can actually run on every rung', async () => {
    const { machine } = bootWreck();
    // Three asks on the opening step; each one should name something typeable.
    for (let i = 0; i < 3; i++) {
      const r = await machine.exec('hint');
      expect(r.stdout, `rung ${i + 1}`).toMatch(/systemctl|ls |cat |grep |vi |nano |sed /);
    }
  });

  it('offers an editor before it offers sed', async () => {
    const { machine } = bootWreck();
    await machine.exec('hint');
    await machine.exec('hint');
    const answer = (await machine.exec('hint')).stdout;
    expect(answer).toContain('vi /etc/life_support.conf');
    expect(answer).toContain('nano /etc/life_support.conf');
    expect(answer.indexOf('vi /etc')).toBeLessThan(answer.indexOf('sed -i'));
  });

  it('nudges about starting the service once the number is right', async () => {
    const { machine } = bootWreck();
    await machine.exec("sed -i 's/^O2_TARGET=.*/O2_TARGET=21/' /etc/life_support.conf");
    const r = await machine.exec('hint');
    expect(r.stdout).toContain('has not noticed');
    expect(r.stdout).not.toContain('sudo');
  });

  it('hides the reboot objective behind the one that keeps you alive', async () => {
    const { machine } = bootWreck();
    expect((await machine.exec('objectives')).stdout)
      .not.toContain('Make the scrubber come back on its own');
    expect((await machine.exec('hint survive-a-reboot')).code).toBe(1);
  });

  it('opens the second objective once the scrubber is running', async () => {
    const { machine } = bootWreck();
    await machine.exec("sed -i 's/^O2_TARGET=.*/O2_TARGET=21/' /etc/life_support.conf");
    await machine.exec('sudo systemctl start scrubber');

    const board = (await machine.exec('objectives')).stdout;
    expect(board.slice(board.indexOf('-- Settled'))).toContain('Get the atmosphere scrubber running');
    expect(board).toContain('> Make the scrubber come back on its own');
    expect((await machine.exec('hint')).stdout).toContain('not safe');
  });
});

/**
 * From the playtest: Chris finished the first puzzle and asked *me* what to do
 * next, while `hint` existed and the chip bar had quietly dropped it. A board
 * the player has to know to ask for is a board most players never see.
 */
describe('the player can always tell what they are doing', () => {
  it('names the objective in their words, not the content\'s id', async () => {
    const { machine } = bootWreck();
    const board = (await machine.exec('objectives')).stdout;
    expect(board).toContain('Get the atmosphere scrubber running');
    expect(board).not.toMatch(/^\s*>?\s*atmosphere$/m);
  });

  it('marks which one they are on', async () => {
    const { machine } = bootWreck();
    expect((await machine.exec('objectives')).stdout)
      .toContain('> Get the atmosphere scrubber running');
  });

  it('says what is in front of them right now, not just the destination', async () => {
    const { machine } = bootWreck();
    expect((await machine.exec('objectives')).stdout).toContain('      put O2_TARGET back');
  });

  it('moves "now" to the next step within the same objective', async () => {
    const { machine } = bootWreck();
    await machine.exec("sed -i 's/^O2_TARGET=.*/O2_TARGET=21/' /etc/life_support.conf");
    const board = (await machine.exec('objectives')).stdout;
    expect(board).toContain('      start the scrubber');
    expect(board).not.toContain('put O2_TARGET back');
  });

  it('keeps the side threads for the player to find', async () => {
    const { machine } = bootWreck();
    // No count, and no side thread named before it is found: a list that
    // says "(optional)" is a game talking about itself (Chris, 2026-12-20).
    const board = (await machine.exec('objectives')).stdout;
    expect(board).not.toMatch(/\d+ of \d+/);
    expect(board).not.toContain('optional');
  });

  it('gives every step a label, or the board has nothing to say', () => {
    for (const objective of WRECK_OBJECTIVES) {
      for (const step of objective.steps) {
        expect(step.label, `${objective.id}/${step.id}`).toBeTruthy();
        expect((step.label ?? '').length, `${objective.id}/${step.id}`).toBeGreaterThan(8);
        // A label is a phrase, not a sentence: it sits under the title.
        expect(step.label ?? '', `${objective.id}/${step.id}`).not.toMatch(/\.$/);
      }
    }
  });

  it('never tells the player to type a command', async () => {
    const { machine } = bootWreck();
    expect((await machine.exec('objectives')).stdout).not.toMatch(/type:?\s/i);
  });
});

/**
 * The invariant the whole engine exists for, applied to objectives: the goal
 * is a fact about the ship, so any honest route there counts.
 */
describe('the objective does not care how you got there', () => {
  const routes: Array<[string, string[]]> = [
    ['sed', ["sed -i 's/O2_TARGET=16/O2_TARGET=21/' /etc/life_support.conf"]],
    ['a redirect, rewriting the file', [
      'echo "# NAV-7 atmosphere controller" > /etc/life_support.conf',
      'echo O2_TARGET=21 >> /etc/life_support.conf',
      'echo SCRUBBER_DUTY=0.4 >> /etc/life_support.conf',
    ]],
    ['grep -v and an append', [
      'grep -v O2_TARGET /etc/life_support.conf > /tmp/conf',
      'echo O2_TARGET=21 >> /tmp/conf',
      'cp /tmp/conf /etc/life_support.conf',
    ]],
    ['a different, still-breathable number', [
      "sed -i 's/O2_TARGET=16/O2_TARGET=23/' /etc/life_support.conf",
    ]],
  ];

  for (const [name, commands] of routes) {
    it(`accepts: ${name}`, async () => {
      const { machine } = bootWreck();
      const atmosphere = WRECK_OBJECTIVES.find((o) => o.id === 'atmosphere')!;
      expect(atmosphere.done(machine)).toBe(false);

      for (const command of commands) {
        const r = await machine.exec(command);
        expect(r.stderr, `${command} -> ${r.stderr}`).toBe('');
      }
      const start = await machine.exec('sudo systemctl start scrubber');
      expect(start.stderr, start.stderr).toBe('');
      expect(atmosphere.done(machine)).toBe(true);
    });
  }

  it('still refuses a target outside the breathable band', async () => {
    const { machine } = bootWreck();
    await machine.exec("sed -i 's/O2_TARGET=16/O2_TARGET=40/' /etc/life_support.conf");
    const r = await machine.exec('sudo systemctl start scrubber');
    expect(r.stderr + r.stdout).toContain('19-23');
    expect(machine.services.get('scrubber')?.state).not.toBe('active');
  });

  it('survives the config being deleted outright', async () => {
    const { machine } = bootWreck();
    // /etc is root's, so this needs sudo -- which is itself worth asserting.
    expect((await machine.exec('rm /etc/life_support.conf')).code).not.toBe(0);
    expect((await machine.exec('sudo rm /etc/life_support.conf')).code).toBe(0);
    expect(oxygenTarget(machine)).toBe(null);
    expect(machine.vfs.exists('/etc/life_support.conf', ROOT_USER)).toBe(false);
    const r = await machine.exec('hint');
    expect(r.code).toBe(0);
  });
});

/**
 * From the first playthrough: `systemctl start` is silent on success, which is
 * correct Unix, so the moment the air came back landed in total silence.
 * The machine stays quiet; ORACLE answers.
 */
describe('the ship reacts when you fix it', () => {
  it('says something the moment the scrubber starts', async () => {
    const { machine, questbook } = bootWreck();
    await machine.exec("sed -i 's/^O2_TARGET=.*/O2_TARGET=21/' /etc/life_support.conf");
    expect(questbook.drainCompleted(machine)).toHaveLength(0);

    await machine.exec('sudo systemctl start scrubber');
    const closed = questbook.drainCompleted(machine);
    expect(closed.map((o) => o.id)).toEqual(['atmosphere']);
    expect(spoken(beatOf(closed[0]!, machine))).toContain('It started');
  });

  it('plays each beat exactly once, however the player got there', async () => {
    const { machine, questbook } = bootWreck();
    await machine.exec("sed -i 's/^O2_TARGET=.*/O2_TARGET=21/' /etc/life_support.conf");
    await machine.exec('sudo systemctl start scrubber');
    expect(questbook.drainCompleted(machine)).toHaveLength(1);
    // Asking again must not replay it.
    expect(questbook.drainCompleted(machine)).toHaveLength(0);
  });

  it('every objective has a beat, so no completion is silent', () => {
    for (const objective of WRECK_OBJECTIVES) {
      expect(objective.onComplete?.length, `${objective.id} needs a beat`).toBeGreaterThan(0);
    }
  });

  it('does not repeat itself between the last beat and the ending', () => {
    const last = spoken(beatOf(WRECK_OBJECTIVES.at(-1)!));
    const ending = spoken(epilogue(bootWreck().machine));
    // The last beat is about the thing the player just did; the ending is
    // about the act. Sharing a sentence between them is how an ending stops
    // feeling like one. Asserted structurally rather than on a quoted line:
    // a test that names the prose has to be edited every time the prose
    // improves, and it gets edited to match, which is not a test.
    expect(last.trim().length, 'the last objective should have a beat').toBeGreaterThan(40);
    const shared = last.split('\n').filter((line) => line.trim().length > 20 && ending.includes(line));
    expect(shared, 'the last beat and the ending share a line').toEqual([]);
  });

  /*
   * Checked against *every* beat, not just the last one. Comparing only the
   * last let a real duplication through: the hull-watch beat spent the whole
   * clipboard reveal -- the number ORACLE has recited for eleven years without
   * having measured it -- and the epilogue then made the same confession over
   * again, so the ending had nothing left to be about.
   */
  it('spends each reveal once, across the whole act', () => {
    const ending = spoken(epilogue(bootWreck().machine)).split('\n');
    for (const objective of WRECK_OBJECTIVES) {
      const beat = spoken(beatOf(objective)).split('\n');
      for (const line of beat) {
        const prose = line.replace(/^ORACLE: /, '').trim();
        if (prose.length < 25) continue;
        expect(
          ending.some((e) => e.includes(prose)),
          `${objective.id}'s beat and the ending both say: ${prose}`,
        ).toBe(false);
      }
    }
  });

  /*
   * The confession is spent once, and it is spent on the hull.
   *
   * It used to be the ending. It moved to the moment the player makes the
   * hull a measured thing, because at the end of the act it had to compete
   * with a rescue and lost -- and because an admission about instruments
   * belongs next to the instrument. The ending must not say it again.
   */
  it('spends the clipboard confession on the hull, and never twice', () => {
    const saying = WRECK_OBJECTIVES.filter((o) => spoken(beatOf(o)).includes('clipboard'));
    expect(saying.map((o) => o.id)).toEqual(['seal-the-breach']);
    expect(spoken(epilogue(bootWreck().machine))).not.toContain('clipboard');
  });
});

/**
 * Numbers ORACLE says out loud, checked against the ship.
 *
 * The hints quote counts -- 540 lines, 68 matches, nine compartments -- because
 * a specific number is what makes a machine sound like it has actually looked.
 * It also means a change to the telemetry generator can quietly turn ORACLE
 * into a liar, and a hint that is wrong about a number is worse than no hint.
 */
describe('the numbers in the writing are the numbers in the world', () => {
  const said = (text: string): boolean =>
    WRECK_OBJECTIVES.some((o) =>
      o.steps.some((st) => st.rungs.some((r) => r.lines.join(' ').includes(text))) ||
      spoken(beatOf(o)).includes(text),
    );

  it('has as many telemetry lines as it claims', async () => {
    const { machine } = bootWreck();
    const count = Number((await machine.exec('wc -l < /var/log/hull.log')).stdout.trim());
    expect(count).toBe(540);
    expect(said('five hundred and forty'), 'the hints should quote 540').toBe(true);
    expect(said('540')).toBe(true);
  });

  it('has as many pressure drops as it claims', async () => {
    const { machine } = bootWreck();
    const count = Number((await machine.exec('grep -c PRESSURE_DROP /var/log/hull.log')).stdout.trim());
    expect(count).toBe(68);
    expect(said('sixty-eight'), 'the hints should quote 68').toBe(true);
  });

  it('names two compartments in the log and only two', async () => {
    const { machine } = bootWreck();
    const tally = await machine.exec(
      "grep PRESSURE_DROP /var/log/hull.log | cut -d' ' -f2 | sort | uniq -c",
    );
    const names = tally.stdout.trim().split('\n').map((l) => l.trim().split(/\s+/)[1]);
    expect(names).toEqual(['C2', 'C7']);
  });

  it('leaves C2 in the past and C7 running to the last line', async () => {
    const { machine } = bootWreck();
    const lastC2 = (await machine.exec('grep C2 /var/log/hull.log | grep DROP | tail -1')).stdout;
    const lastAll = (await machine.exec('tail -1 /var/log/hull.log')).stdout;
    expect(lastAll).toContain('C9');
    const lastC7 = (await machine.exec('grep C7 /var/log/hull.log | tail -1')).stdout;
    expect(lastC7).toContain('PRESSURE_DROP');
    // C2's last drop must be strictly older than C7's, or the dates do not
    // settle the question the way the hint says they do.
    expect(lastC2.slice(0, 16) < lastC7.slice(0, 16)).toBe(true);
  });

  it('has nine compartments, as everything aboard says it does', async () => {
    const { machine } = bootWreck();
    const files = (await machine.exec('ls /etc/hull')).stdout.trim().split(/\s+/);
    expect(files).toHaveLength(9);
  });

  it('opens with exactly one compartment unsealed', async () => {
    const { machine } = bootWreck();
    const open = (await machine.exec('grep -l "SEALED=no" /etc/hull/*.conf')).stdout.trim();
    expect(open).toBe('/etc/hull/c7.conf');
  });
});

/**
 * The rule this enforces, which is worth more than the test:
 *
 *   **The hint system must never be the only path.** It is a safety net. Every
 *   command an objective actually requires has to be reachable from something
 *   in the world -- the note, a log, an error message, or `man` -- by a player
 *   who never types `hint` at all.
 *
 * This was found by Chris asking "how is the player supposed to know
 * `sudo systemctl start scrubber`?" The answer was: from `man systemctl`, which
 * has it -- and nothing in the game had ever mentioned that `man` exists.
 */
describe('every required command is discoverable without the hint system', () => {
  /** Everything the player can read that is not a hint. */
  async function worldText(): Promise<string> {
    const { machine } = bootWreck();
    const sources = [
      'cat README',
      'cat /var/log/boot.log',
      'systemctl status scrubber',
      'systemctl status hull-monitor',
      'systemctl',
      'man systemctl',
      'man sudo',
      'man chmod',
      'man grep',
      'help',
      'cat /home/vasquez/.bash_history',
      'cat /home/vasquez/notes/hull-notes.txt',
      'cat /home/vasquez/notes/todo',
      'cat /mnt/deck-c/README',
    ];
    let all = opening();
    for (const s of sources) {
      const r = await machine.exec(s);
      all += '\n' + r.stdout + r.stderr;
    }
    return all;
  }

  it('the cold open teaches man', () => {
    expect(opening()).toContain('man ');
  });

  it('the note sends the player to the manual, not to the daemon', async () => {
    const { machine } = bootWreck();
    const readme = (await machine.exec('cat README')).stdout;
    expect(readme).toContain('man systemctl');
  });

  it('names systemctl start somewhere a player can find it', async () => {
    expect(await worldText()).toContain('start');
  });

  it('explains that starting a service needs privilege', async () => {
    expect(await worldText()).toMatch(/sudo/);
  });

  it('a bare systemctl points somewhere useful', async () => {
    const { machine } = bootWreck();
    const r = await machine.exec('systemctl');
    expect(r.stdout).toContain('man systemctl');
  });

  it('names chmod +x somewhere a player who never asks for a hint can find it', async () => {
    const text = await worldText();
    expect(text).toContain('chmod +x');
  });

  it('names grep and the log it is for', async () => {
    const text = await worldText();
    expect(text).toContain('grep');
    expect(text).toContain('/var/log/hull.log');
  });

  it('says which compartment configuration file to look at', async () => {
    const text = await worldText();
    expect(text).toContain('/etc/hull');
  });

  it('man chmod explains the execute bit, on both tracks', async () => {
    for (const track of ['operator', 'cadet'] as const) {
      const { machine } = bootWreck({ track });
      const page = (await machine.exec('man chmod')).stdout;
      expect(page, `${track} track`).toMatch(/\+x|execut/i);
    }
  });

  it('man systemctl actually documents start and enable, on both tracks', async () => {
    for (const track of ['operator', 'cadet'] as const) {
      const { machine } = bootWreck({ track });
      const page = (await machine.exec('man systemctl')).stdout;
      expect(page, `${track} track`).toContain('start');
      expect(page, `${track} track`).toContain('enable');
    }
  });
});

/**
 * The board prints titles, so the titles have to be what the player types.
 * Found by Codex on the colour pass.
 */
describe('the board and the hint command agree on names', () => {
  it('takes a title from the board', async () => {
    const { machine } = bootWreck();
    expect((await machine.exec('hint Get the atmosphere scrubber running')).code).toBe(0);
  });

  it('takes a prefix of one', async () => {
    const { machine } = bootWreck();
    expect((await machine.exec('hint Get the atmosphere')).code).toBe(0);
  });

  it('every title on the board can be asked about once it is unlocked', async () => {
    const { machine } = bootWreck();
    const route = [
      "sed -i 's/^O2_TARGET=.*/O2_TARGET=21/' /etc/life_support.conf",
      'sudo systemctl start scrubber',
      'sudo systemctl enable scrubber',
      'sudo chmod +x /usr/local/bin/hull-check',
      'sudo systemctl start hull-monitor',
      'sudo systemctl enable hull-monitor',
    ];
    // Walk the act, and at each point the objective the board marks as
    // current must be askable by the exact words the board printed.
    for (const step of ['', ...route]) {
      if (step !== '') await machine.exec(step);
      const board = (await machine.exec('objectives')).stdout;
      const current = /^> \[ \] (.+)$/m.exec(board)?.[1];
      if (current === undefined) continue;
      const asked = await machine.exec(`hint ${current}`);
      expect(asked.code, `hint ${current}`).toBe(0);
    }
  });

  it('suggests real titles when the name is wrong', async () => {
    const { machine } = bootWreck();
    const r = await machine.exec('hint whatever');
    expect(r.stdout).toContain('Get the atmosphere scrubber running');
  });
});

/**
 * Curiosity has to pay when it happens, and by whatever route it happens.
 *
 * From a playtest: Chris read Bowen's pod manifest early, grepped the heading
 * into his logs directory, and the game said nothing. Two separate bugs, both
 * of them the same mistake in different clothes -- the objective was asserting
 * on things that were not world state.
 *
 * 1. The goal named an exact path, `logs/bowen-heading.txt`, so a player who
 *    chose any other filename had done the whole job and failed the check.
 *    That is `CLAUDE.md`'s rule broken in the least obvious way: not by
 *    reading what was typed, but by requiring one spelling of a right answer.
 * 2. The objective was gated behind `seal-the-breach`, purely so LUNA would be
 *    awake for one line of the beat, so even the exact filename was held in
 *    silence until much later.
 */
describe('the optional threads pay when they are found', () => {
  const beats = async (w: ReturnType<typeof bootWreck>, command: string): Promise<string> => {
    await w.machine.exec(command);
    w.machine.tick(1000);
    w.afterCommand();
    return w.questbook.drainCompleted(w.machine).map((o) => o.id).join(',');
  };

  it('accepts any filename the player chose', async () => {
    for (const command of [
      "grep -i heading /home/bowen/pod-manifest.txt > logs/bowen.txt",
      "grep -i heading /home/bowen/pod-manifest.txt > notes.txt",
      "grep -i heading /home/bowen/pod-manifest.txt >> logs/everything-i-know",
      "cp /home/bowen/pod-manifest.txt /home/dewitt/logs/",
      "echo 'bowen went to 114 mark 9' > logs/x",
    ]) {
      const w = bootWreck();
      expect(await beats(w, command), command).toContain('trace-bowen');
    }
  });

  it('fires on the very first turn, with nothing else done', async () => {
    const w = bootWreck();
    const closed = await beats(w, "grep -i heading /home/bowen/pod-manifest.txt > logs/bowen.txt");
    expect(closed).toBe('trace-bowen');
    // And the beat reads, with ORACLE covering for a LUNA who is not up yet.
    const said = spoken(beatOf(WRECK_OBJECTIVES.find((o) => o.id === 'trace-bowen')!, w.machine));
    expect(said).toContain('One-one-four mark nine');
    expect(said).not.toContain('LUNA:');
  });

  it('gives LUNA her line once she is awake', async () => {
    const w = bootWreck();
    await beats(w, 'sudo chmod +x /usr/local/bin/hull-check');
    await beats(w, 'sudo systemctl start hull-monitor');
    const said = spoken(beatOf(WRECK_OBJECTIVES.find((o) => o.id === 'trace-bowen')!, w.machine));
    expect(said).toContain('LUNA:');
  });

  it('does the same for the v43 link, including readlink', async () => {
    for (const command of [
      'ls -l /opt/luna > logs/luna.txt',
      'readlink /opt/luna/v43 > logs/where.txt',
      'ls -l /opt/luna | grep v43 > logs/x',
    ]) {
      const w = bootWreck();
      expect(await beats(w, command), command).toContain('map-v43');
    }
  });

  it('is not satisfied by reading without recording', async () => {
    const w = bootWreck();
    expect(await beats(w, 'cat /home/bowen/pod-manifest.txt')).toBe('');
    expect(await beats(w, 'ls -l /opt/luna')).toBe('');
  });
});

/**
 * The descriptor, which is how the app now starts this game.
 *
 * Worth a test of its own because the reason games two and three were
 * unreachable for a while was that nothing exercised the path the app takes --
 * every test called `bootWreck` directly, so the seam the host used had no
 * coverage at all. This is that seam.
 */
describe('as the host starts it', () => {
  it('boots from its descriptor and answers a command', async () => {
    const session = await WRECK.boot({});
    expect((await session.machine.exec('ls /etc')).stdout).toContain('ferry.profile');
  });

  it('needs no interpreter, and says so by not asking for one', () => {
    expect(WRECK.needs).toBeUndefined();
    expect(WRECK.id).toBe('wreck');
    expect(WRECK.number).toBe(1);
  });

  it('opens and ends through the contract', async () => {
    const session = await WRECK.boot({});
    expect(WRECK.coldOpen(session.machine).length).toBeGreaterThan(5);
    expect(WRECK.epilogue(session.machine).length).toBeGreaterThan(5);
  });

  it('carries the per-turn hook the host drives every command', async () => {
    const session = await WRECK.boot({});
    // The one piece of this game's session that the first draft of the contract
    // left out. LUNA needs it; an optional field that is quietly absent here
    // would mean she simply never spoke.
    expect(typeof session.afterCommand).toBe('function');
    expect(session.afterCommand?.()).toBeInstanceOf(Array);
  });

  it('restores through the contract, keeping the run', async () => {
    const live = await WRECK.boot({});
    await live.machine.exec('echo kept > /home/dewitt/note.txt');

    const back = await WRECK.restore(
      { machine: live.machine.snapshot(), quest: live.questbook.snapshot() },
      {},
    );
    expect((await back.machine.exec('cat /home/dewitt/note.txt')).stdout).toBe('kept\n');
  });
});
