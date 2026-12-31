const VOICE_SAMPLE_RATE = 16000;
const RMS_THRESHOLD = 0.018;

function requestNativeMicrophone(bridge) {
  return new Promise((resolve) => {
    if (typeof bridge?.requestMicrophonePermission !== 'function') {
      resolve(true);
      return;
    }
    const previous = globalThis.GillaAndroidPermissionResult;
    const timer = setTimeout(() => {
      globalThis.GillaAndroidPermissionResult = previous;
      resolve(false);
    }, 15000);
    globalThis.GillaAndroidPermissionResult = (granted) => {
      clearTimeout(timer);
      globalThis.GillaAndroidPermissionResult = previous;
      resolve(Boolean(granted));
    };
    try { bridge.requestMicrophonePermission(); } catch { resolve(false); }
  });
}

function downsample(input, inputRate, outputRate) {
  if (inputRate === outputRate) return input;
  const ratio = inputRate / outputRate;
  const length = Math.max(1, Math.floor(input.length / ratio));
  const output = new Int16Array(length);
  for (let index = 0; index < length; index += 1) {
    const start = Math.floor(index * ratio);
    const end = Math.min(input.length, Math.floor((index + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let cursor = start; cursor < end; cursor += 1) {
      sum += input[cursor];
      count += 1;
    }
    output[index] = count ? Math.max(-32768, Math.min(32767, Math.round(sum / count))) : 0;
  }
  return output;
}

export class VoiceChat {
  constructor({ network, onLevel, onStatus } = {}) {
    this.network = network;
    this.onLevel = onLevel;
    this.onStatus = onStatus;
    this.enabled = false;
    this.stream = null;
    this.context = null;
    this.source = null;
    this.processor = null;
    this.rms = 0;
    this.lastSent = 0;
    this.playback = [];
  }

  async toggle() {
    if (this.enabled) {
      this.disable();
      return false;
    }
    await this.enable();
    return this.enabled;
  }

  async enable() {
    if (this.enabled) return true;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.onStatus?.('Este navegador não oferece microfone.');
      return false;
    }
    const bridge = globalThis.GillaAndroid;
    const permitted = await requestNativeMicrophone(bridge);
    if (!permitted) {
      this.onStatus?.('Permissão do microfone negada.');
      return false;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
      this.context = new AudioContext();
      await this.context.resume();
      this.source = this.context.createMediaStreamSource(this.stream);
      this.processor = this.context.createScriptProcessor(1024, 1, 1);
      this.processor.onaudioprocess = (event) => this.capture(event);
      this.source.connect(this.processor);
      // A zero-gain node keeps the processor alive without playing the microphone.
      const mute = this.context.createGain();
      mute.gain.value = 0;
      this.processor.connect(mute);
      mute.connect(this.context.destination);
      this.enabled = true;
      this.onStatus?.('Microfone ativo.');
      return true;
    } catch (error) {
      this.disable();
      this.onStatus?.(error.name === 'NotAllowedError' ? 'Permissão do microfone negada.' : `Microfone: ${error.message}`);
      return false;
    }
  }

  capture(event) {
    if (!this.enabled) return;
    const input = event.inputBuffer.getChannelData(0);
    let sum = 0;
    const pcm = new Int16Array(input.length);
    for (let index = 0; index < input.length; index += 1) {
      const sample = Math.max(-1, Math.min(1, input[index]));
      sum += sample * sample;
      pcm[index] = Math.round(sample * 32767);
    }
    this.rms = Math.sqrt(sum / Math.max(1, input.length));
    const active = this.rms > RMS_THRESHOLD;
    this.onLevel?.(active ? Math.min(1, this.rms * 5) : 0);
    const now = performance.now();
    if (now - this.lastSent > 45) {
      this.lastSent = now;
      this.network.sendVoice(active ? Math.min(1, this.rms * 5) : 0, active);
    }
    if (this.network.connected && active) {
      this.network.sendAudio(downsample(pcm, this.context.sampleRate, VOICE_SAMPLE_RATE));
    }
  }

  async play(samples) {
    if (!this.enabled || !samples?.length || !this.context) return;
    // Limit queued audio so a slow connection cannot accumulate latency.
    if (this.playback.length > 12) this.playback.shift();
    const buffer = this.context.createBuffer(1, samples.length, VOICE_SAMPLE_RATE);
    const channel = buffer.getChannelData(0);
    for (let index = 0; index < samples.length; index += 1) channel[index] = samples[index] / 32768;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);
    source.onended = () => { this.playback = this.playback.filter((item) => item !== source); };
    this.playback.push(source);
    source.start();
  }

  disable() {
    this.enabled = false;
    this.processor?.disconnect();
    this.source?.disconnect();
    this.stream?.getTracks().forEach((track) => track.stop());
    for (const source of this.playback) {
      try { source.stop(); } catch { /* already stopped */ }
    }
    this.playback = [];
    this.stream = null;
    this.source = null;
    this.processor = null;
    if (this.context && this.context.state !== 'closed') this.context.close().catch(() => {});
    this.context = null;
    this.rms = 0;
    this.onLevel?.(0);
    this.onStatus?.('Voz desligada.');
  }
}
