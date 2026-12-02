/*
 * Live view on the host: reads an HDMI capture device (shown to the computer as a
 * camera), shows it locally, and sends JPEG frames to remote viewers while any are watching.
 */
(function () {
  'use strict';
  const CAPTURE_MATCH = /capture|hdmi|cam ?link|elgato|usb video|uvc|av to usb|magewell|avermedia|video grabber|ezcap|hagibis|guermok/i;

  class VideoCapture {
    constructor(opts) {
      this.videoEl = opts.videoEl;
      this.onStatus = opts.onStatus || function () {};
      this.pushFrame = opts.pushFrame || function () {};
      this.onVideoOff = opts.onVideoOff || function () {};
      this.prefs = Object.assign({ deviceId: '', label: '', fps: 10, width: 640 }, opts.prefs || {});
      this.stream = null;
      this.viewers = 0;
      this.timer = null;
      this.busy = false;
      this.canvas = document.createElement('canvas');
      this.devices = [];
      this.error = '';
    }

    status() {
      const track = this.stream && this.stream.getVideoTracks()[0];
      return {
        available: !!(track && track.readyState === 'live'),
        label: track ? track.label : '',
        fps: this.prefs.fps,
        width: this.prefs.width,
        viewers: this.viewers,
        error: this.error,
      };
    }

    emit() {
      this.onStatus(this.status());
    }

    async listDevices() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
      let list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      // Device names are hidden until video access has been granted once
      if (list.length && list.every((d) => !d.label) && !this.stream) {
        try {
          const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          s.getTracks().forEach((t) => t.stop());
          list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        } catch (e) {
          this.error = 'Video access was blocked. On a Mac, allow it in System Settings → Privacy & Security → Camera.';
        }
      }
      this.devices = list.map((d, i) => ({ deviceId: d.deviceId, label: d.label || 'Video device ' + (i + 1) }));
      return this.devices;
    }

    /** Pick the saved device, else something that looks like a capture card. */
    async autoStart() {
      // Never touch a camera unless someone has chosen a video source before
      if (!this.prefs.deviceId && !this.prefs.label) return this.emit();
      const list = await this.listDevices();
      const saved = list.find((d) => d.deviceId === this.prefs.deviceId) || list.find((d) => this.prefs.label && d.label === this.prefs.label);
      const guess = saved || list.find((d) => CAPTURE_MATCH.test(d.label));
      if (guess) await this.start(guess.deviceId);
      else this.emit();
    }

    async start(deviceId) {
      this.stop(true);
      this.error = '';
      if (!deviceId) {
        this.prefs.deviceId = '';
        this.prefs.label = '';
        this.emit();
        return;
      }
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        });
      } catch (e) {
        this.stream = null;
        this.error = 'Could not open the video device: ' + (e && e.message ? e.message : e) + '. Is another app using it?';
        this.emit();
        return;
      }
      const track = this.stream.getVideoTracks()[0];
      track.addEventListener('ended', () => {
        this.error = 'The video device was unplugged.';
        this.stop();
      });
      this.prefs.deviceId = deviceId;
      this.prefs.label = track.label;
      this.videoEl.srcObject = this.stream;
      this.videoEl.play().catch(() => {});
      this.restartPump();
      this.emit();
    }

    stop(quiet) {
      clearInterval(this.timer);
      this.timer = null;
      if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
      this.videoEl.srcObject = null;
      this.onVideoOff();
      if (!quiet) this.emit();
    }

    setQuality(fps, width) {
      this.prefs.fps = fps;
      this.prefs.width = width;
      this.restartPump();
      this.emit();
    }

    setViewers(n) {
      this.viewers = n;
      this.emit();
    }

    restartPump() {
      clearInterval(this.timer);
      if (!this.stream) return;
      this.timer = setInterval(() => this.grab(), Math.round(1000 / this.prefs.fps));
    }

    grab() {
      if (this.busy || this.viewers <= 0) return;
      const v = this.videoEl;
      if (!v.videoWidth || v.readyState < 2) return;
      const w = this.prefs.width;
      const h = Math.round((w * v.videoHeight) / v.videoWidth / 2) * 2;
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.canvas.getContext('2d').drawImage(v, 0, 0, w, h);
      this.busy = true;
      this.canvas.toBlob(
        (blob) => {
          if (!blob) {
            this.busy = false;
            return;
          }
          blob.arrayBuffer().then((buf) => {
            this.busy = false;
            this.pushFrame(new Uint8Array(buf));
          }, () => (this.busy = false));
        },
        'image/jpeg',
        0.72
      );
    }
  }

  window.V8Video = VideoCapture;
})();
