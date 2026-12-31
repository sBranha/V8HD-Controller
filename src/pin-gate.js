'use strict';
/*
 * Checks the PIN other screens send. Five different wrong PINs from one place, and that place waits 30 seconds.
 * A screen that hasn't been given a PIN yet isn't guessing, and one that keeps sending the same old PIN is one guess,
 * so neither gets a person locked out before they've typed anything.
 */
function createPinGate(getPin, now = Date.now) {
  const wrong = new Map(); // ip -> { tried, until }
  return {
    ok(ip, given) {
      const pin = String((getPin && getPin()) || '');
      if (!pin) return true;
      given = String(given || '');
      const f = wrong.get(ip);
      if (f && f.until > now()) return false;
      if (given === pin) {
        wrong.delete(ip);
        return true;
      }
      if (!given) return false;
      const tried = f && !f.until ? f.tried : new Set();
      tried.add(given);
      wrong.set(ip, { tried, until: tried.size >= 5 ? now() + 30000 : 0 });
      return false;
    },
    /** seconds left before this place can try again */
    wait(ip) {
      const f = wrong.get(ip);
      return f && f.until > now() ? Math.ceil((f.until - now()) / 1000) : 0;
    },
  };
}
module.exports = { createPinGate };
