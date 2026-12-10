const sampleRate = 16000;

export function startBrowserVoice({ createSession, endSession, onState }) {
  let stopped = false;
  let stream, context, capture, source, socket, session, connectTimer, durationTimer;
  let nextPlayback = 0;
  const playback = new Set();

  function clearPlayback() {
    for (const node of playback) node.stop();
    playback.clear();
    nextPlayback = 0;
  }
  function stop(state = "ended", message = "Gespräch beendet. Das Mikrofon ist ausgeschaltet.") {
    if (stopped) return;
    stopped = true;
    clearTimeout(connectTimer);
    clearTimeout(durationTimer);
    window.removeEventListener("pagehide", pagehide);
    window.removeEventListener("hashchange", pagehide);
    stream?.getTracks().forEach((track) => track.stop());
    capture?.disconnect();
    source?.disconnect();
    clearPlayback();
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "end-call" }));
    socket?.close();
    void context?.close();
    if (session) void endSession(session.id).catch(() => {});
    onState(state, message);
  }
  const pagehide = () => stop();
  window.addEventListener("pagehide", pagehide);
  window.addEventListener("hashchange", pagehide);
  onState("connecting", "Verbindung wird aufgebaut. Bitte den Mikrofonzugriff erlauben.");
  connectTimer = setTimeout(() => stop("error", "Die Verbindung dauert zu lange. Bitte erneut versuchen."), 30000);

  async function connect() {
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
        throw new Error("Der Browser benötigt HTTPS und Zugriff auf ein Mikrofon.");
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }, video: false });
      if (stopped) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      context = new AudioContext({ sampleRate });
      await context.resume();
      if (stopped) return;
      if (context.sampleRate !== sampleRate) throw new Error("Dieses Audiogerät unterstützt das benötigte Audioformat nicht.");
      stream.getAudioTracks().forEach((track) => track.addEventListener("ended", () => stop("error", "Das Mikrofon wurde getrennt. Bitte erneut verbinden.")));
      await context.audioWorklet.addModule("/voice-capture.js");
      if (stopped) return;
      session = await createSession();
      if (stopped) {
        void endSession(session.id).catch(() => {});
        return;
      }
      socket = new WebSocket(session.websocketUrl);
      socket.binaryType = "arraybuffer";
      socket.onopen = () => {
        if (stopped) return;
        clearTimeout(connectTimer);
        try {
          source = context.createMediaStreamSource(stream);
          capture = new AudioWorkletNode(context, "voice-capture");
          capture.onprocessorerror = () => stop("error", "Die Mikrofonverarbeitung wurde unterbrochen. Bitte erneut versuchen.");
          capture.port.onmessage = ({ data }) => {
            if (socket.readyState !== WebSocket.OPEN) return;
            if (socket.bufferedAmount > sampleRate * 2 * 3) {
              stop("error", "Die Audioverbindung ist zu langsam. Bitte erneut verbinden.");
              return;
            }
            socket.send(data);
          };
          source.connect(capture);
          capture.connect(context.destination);
          durationTimer = setTimeout(() => stop(), session.maxDurationSeconds * 1000);
          onState("active", "Gespräch aktiv. Sie können jetzt sprechen.");
        } catch {
          stop("error", "Die Mikrofonverarbeitung konnte nicht gestartet werden. Bitte erneut versuchen.");
        }
      };
      socket.onmessage = ({ data }) => {
        if (stopped) return;
        if (typeof data === "string") {
          let event;
          try { event = JSON.parse(data); } catch { return; }
          if (event.type === "speech-update" && event.role === "user" && event.status === "started") clearPlayback();
          if (event.type === "status-update" && event.status === "ended") stop();
          if (event.type === "error") stop("error", "Der Sprachdienst hat das Gespräch unterbrochen. Bitte erneut versuchen.");
          return;
        }
        if (!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength % 2) return;
        const pcm = new DataView(data);
        const buffer = context.createBuffer(1, data.byteLength / 2, sampleRate);
        const channel = buffer.getChannelData(0);
        for (let i = 0; i < channel.length; i++) channel[i] = pcm.getInt16(i * 2, true) / 32768;
        const node = context.createBufferSource();
        node.buffer = buffer;
        node.connect(context.destination);
        playback.add(node);
        node.onended = () => { playback.delete(node); node.disconnect(); };
        nextPlayback = Math.max(context.currentTime, nextPlayback);
        node.start(nextPlayback);
        nextPlayback += buffer.duration;
      };
      socket.onerror = () => stop("error", "Die Audioverbindung ist fehlgeschlagen. Bitte erneut versuchen.");
      socket.onclose = ({ code }) => stop(code === 1000 ? "ended" : "error", code === 1000
        ? "Gespräch beendet. Das Mikrofon ist ausgeschaltet."
        : "Die Audioverbindung wurde unterbrochen. Das Mikrofon ist ausgeschaltet.");
    } catch (error) {
      const message = error.name === "NotAllowedError" || error.name === "SecurityError"
        ? "Mikrofonzugriff verweigert. Erlauben Sie das Mikrofon in den Browser-Einstellungen und versuchen Sie es erneut."
        : error.name === "NotFoundError"
          ? "Kein Mikrofon gefunden. Bitte ein Mikrofon anschließen."
          : error.name === "NotSupportedError"
            ? "Dieser Browser kann kein Mikrofon bereitstellen. Bitte einen aktuellen Browser mit Audiozugriff verwenden."
          : error.name === "NotReadableError"
            ? "Das Mikrofon ist nicht verfügbar. Prüfen Sie, ob eine andere Anwendung es verwendet."
            : error.message;
      stop("error", message);
    }
  }
  void connect();
  return { stop };
}
