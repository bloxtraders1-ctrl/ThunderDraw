'use strict';

window.tdHouseSound = function createGameSound(toggle, title) {
  const preference = 'td-' + title.toLowerCase() + '-sound';
  let enabled = true;
  try { enabled = localStorage.getItem(preference) !== 'off'; } catch {}
  let audio;
  let output;

  function updateToggle() {
    toggle.setAttribute('aria-pressed', String(enabled));
    toggle.title = (enabled ? 'Mute ' : 'Enable ') + title + ' sounds';
    if (output) output.gain.value = enabled ? 0.42 : 0;
  }

  function unlock() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!enabled || !Context) return;
    try {
      if (!audio) {
        audio = new Context();
        output = audio.createGain();
        output.connect(audio.destination);
        updateToggle();
      }
      if (audio.state !== 'running') return audio.resume().catch(() => {});
    } catch {}
  }

  function tone(frequency, delay, length, volume, shape = 'triangle') {
    if (!enabled || document.hidden || audio?.state !== 'running' || !output) return;
    try {
      const start = audio.currentTime + delay;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = shape;
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, start + length);
      oscillator.connect(gain);
      gain.connect(output);
      oscillator.start(start);
      oscillator.stop(start + length);
    } catch {}
  }

  toggle.addEventListener('click', () => {
    enabled = !enabled;
    try { localStorage.setItem(preference, enabled ? 'on' : 'off'); } catch {}
    updateToggle();
    if (enabled) unlock();
  });
  updateToggle();
  const towerCues = {
    start: [[196, 0, .10, .15], [293.66, .08, .15, .13], [392, .15, .18, .12]],
    door: [[148, 0, .045, .18, 'sine'], [420, .029, .038, .085]],
    trap: [[146.83, 0, .22, .24, 'sine'], [109, .03, .23, .14], [73.42, .13, .26, .17, 'sine']],
    cashout: [[392, 0, .14, .17], [523.25, .075, .18, .19], [659.25, .15, .25, .15]],
    summit: [[392, 0, .16, .15], [493.88, .08, .17, .16], [587.33, .16, .20, .17],
      [783.99, .25, .30, .18], [987.77, .26, .25, .09, 'sine']],
  };
  const mineCues = {
    tap: [[173, 0, .045, .1, 'sine']],
    hit: [[94, 0, .24, .29, 'sine'], [67, .055, .24, .19, 'sine'], [162, .02, .095, .1]],
    cashout: [[523.25, 0, .19, .18], [659.25, .07, .19, .17], [783.99, .14, .25, .16], [1046.5, .22, .26, .12, 'sine']],
    cleared: [[523.25, 0, .18, .18], [659.25, .065, .18, .16], [783.99, .13, .23, .18], [1046.5, .21, .31, .19],
      [1318.51, .26, .28, .12, 'sine']],
  };
  return {
    unlock,
    tick: progress => tone(310 + 485 * progress, 0, 0.047, 0.12),
    kenoSelect(picked) {
      void Promise.resolve(unlock()).then(() => {
        tone(picked ? 610 : 430, 0, 0.047, 0.14);
        if (picked) tone(810, 0.026, 0.051, 0.095);
      });
    },
    kenoDraw(matched, index) {
      tone((matched ? 590 : 340) + index * 12, 0, matched ? 0.085 : 0.042, matched ? 0.18 : 0.09);
      if (matched) tone(880 + index * 16, 0.034, 0.11, 0.14);
    },
    tower(cue, floor = 0) {
      if (cue === 'safe') {
        const note = 329.63 * 2 ** ((floor - 1) / 12);
        tone(note, 0, .095, .17);
        tone(note * 1.5, .065, .16, .15);
        tone(note * 2, .083, .18, .08, 'sine');
      } else {
        for (const notes of towerCues[cue]) tone(...notes);
      }
    },
    mine(cue, diamonds = 0) {
      if (cue === 'diamond') {
        const pitch = 494 * 2 ** (Math.min(diamonds - 1, 12) / 15);
        tone(pitch, 0, .11, .18);
        tone(pitch * 1.5, .043, .14, .115, 'sine');
      } else {
        for (const notes of mineCues[cue]) tone(...notes);
      }
    },
    card: delay => tone(294, delay, 0.038, 0.15),
    push: () => tone(440, 0, 0.105, 0.15),
    finish(won, fast) {
      const notes = won ? [523.25, 659.25, 783.99, 1046.5] : [369.99, 277.18, 196];
      const spacing = fast ? 0.036 : (won ? 0.072 : 0.105);
      notes.forEach((frequency, index) => {
        const length = fast ? 0.073 : (index ? 0.18 : 0.14);
        tone(frequency, index * spacing, length, won ? 0.26 : 0.21);
      });
    },
  };
};
