import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import {
  remoteCoopStartGamepad,
  remoteCoopUpdateGamepad,
  remoteCoopStopGamepad,
} from "./tauri";

export type RemoteCoopConnectionState =
  | "idle"
  | "selecting_screen"
  | "waiting"
  | "connecting"
  | "connected"
  | "disconnected"
  | "error";

export interface GamepadPacket {
  b: number;
  lt: number;
  rt: number;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

function axisToI16(val: number | undefined): number {
  const n = typeof val === "number" && !Number.isNaN(val) ? val : 0;
  const clamped = Math.max(-1, Math.min(1, n));
  if (Math.abs(clamped) < 0.06) return 0; // small deadzone
  return Math.round(clamped * 32767);
}

/** Converts standard HTML5 Gamepad API state to XInput (ViGEmBus Xbox 360) fields. */
export function readStandardGamepadPacket(gp: Gamepad): GamepadPacket {
  const pressed = (idx: number) => Boolean(gp.buttons[idx]?.pressed);
  let b = 0;
  if (pressed(12)) b |= 0x0001; // DPAD_UP
  if (pressed(13)) b |= 0x0002; // DPAD_DOWN
  if (pressed(14)) b |= 0x0004; // DPAD_LEFT
  if (pressed(15)) b |= 0x0008; // DPAD_RIGHT
  if (pressed(9)) b |= 0x0010; // START
  if (pressed(8)) b |= 0x0020; // BACK
  if (pressed(10)) b |= 0x0040; // LEFT_THUMB
  if (pressed(11)) b |= 0x0080; // RIGHT_THUMB
  if (pressed(4)) b |= 0x0100; // LEFT_SHOULDER
  if (pressed(5)) b |= 0x0200; // RIGHT_SHOULDER
  if (pressed(16)) b |= 0x0400; // GUIDE
  if (pressed(0)) b |= 0x1000; // A
  if (pressed(1)) b |= 0x2000; // B
  if (pressed(2)) b |= 0x4000; // X
  if (pressed(3)) b |= 0x8000; // Y

  const lt = Math.max(0, Math.min(255, Math.round((gp.buttons[6]?.value ?? 0) * 255)));
  const rt = Math.max(0, Math.min(255, Math.round((gp.buttons[7]?.value ?? 0) * 255)));

  // In Gamepad API Y-axis up is -1, while XInput thumb_ly/thumb_ry up is +32767
  const lx = axisToI16(gp.axes[0]);
  const ly = axisToI16(-(gp.axes[1] ?? 0));
  const rx = axisToI16(gp.axes[2]);
  const ry = axisToI16(-(gp.axes[3] ?? 0));

  return { b, lt, rt, lx, ly, rx, ry };
}

export interface RemoteCoopHostHandle {
  roomId: string;
  vigemActive: boolean;
  replaceVideoWindow: () => Promise<void>;
  stop: () => Promise<void>;
}

export async function startRemoteCoopHost(options: {
  roomId: string;
  onStateChange: (state: RemoteCoopConnectionState, detail?: string) => void;
  onGamepadConnected?: (active: boolean) => void;
}): Promise<RemoteCoopHostHandle> {
  if (!supabase) {
    throw new Error("Supabase no está configurado.");
  }

  options.onStateChange("selecting_screen");

  let stream: MediaStream;
  try {
    const displayOptions: DisplayMediaStreamOptions & { systemAudio?: string } = {
      video: {
        frameRate: { ideal: 60, max: 60 },
      },
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      systemAudio: "include",
    };
    stream = await navigator.mediaDevices.getDisplayMedia(displayOptions);
  } catch (err) {
    // Fallback sin audio si el entorno/ventana rechaza audio
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 60, max: 60 } },
        audio: false,
      });
    } catch {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`No se capturó la pantalla: ${msg}`);
    }
  }

  let vigemActive = false;
  try {
    await remoteCoopStartGamepad();
    vigemActive = true;
  } catch {
    vigemActive = false;
  }

  let pc: RTCPeerConnection | null = null;
  let channel: RealtimeChannel | null = null;
  let stopped = false;
  let remoteDescSet = false;
  const pendingIce: RTCIceCandidateInit[] = [];

  const setupPeer = () => {
    if (pc) {
      pc.close();
      pc = null;
    }
    remoteDescSet = false;
    pendingIce.length = 0;

    const nextPc = new RTCPeerConnection(RTC_CONFIG);
    pc = nextPc;

    for (const track of stream.getTracks()) {
      nextPc.addTrack(track, stream);
    }

    // Host (Offerer) creates the gamepad DataChannel so SCTP is negotiated in the Offer SDP
    const dc = nextPc.createDataChannel("gamepad", { ordered: false, maxRetransmits: 0 });
    dc.onopen = () => {
      options.onGamepadConnected?.(true);
    };
    dc.onclose = () => {
      options.onGamepadConnected?.(false);
    };
    dc.onmessage = (msgEv) => {
      if (!vigemActive || stopped) return;
      try {
        const pkt = JSON.parse(String(msgEv.data)) as GamepadPacket;
        void remoteCoopUpdateGamepad(
          pkt.b | 0,
          pkt.lt | 0,
          pkt.rt | 0,
          pkt.lx | 0,
          pkt.ly | 0,
          pkt.rx | 0,
          pkt.ry | 0
        );
      } catch {
        // ignore malformed packet
      }
    };

    nextPc.onicecandidate = (ev) => {
      if (ev.candidate && channel && !stopped) {
        void channel.send({
          type: "broadcast",
          event: "ice",
          payload: { from: "host", candidate: ev.candidate.toJSON() },
        });
      }
    };

    nextPc.onconnectionstatechange = () => {
      if (stopped) return;
      const st = nextPc.connectionState;
      if (st === "connected") {
        options.onStateChange("connected");
      } else if (st === "connecting") {
        options.onStateChange("connecting");
      } else if (st === "disconnected" || st === "failed" || st === "closed") {
        options.onGamepadConnected?.(false);
        options.onStateChange("waiting", "Tu amigo se desconectó. Esperando reconexión...");
      }
    };

    return nextPc;
  };

  channel = supabase.channel(`remote-coop:${options.roomId}`, {
    config: { broadcast: { self: false } },
  });

  channel
    .on("broadcast", { event: "guest-ready" }, async () => {
      if (stopped) return;
      options.onStateChange("connecting");
      const activePc = setupPeer();
      try {
        const offer = await activePc.createOffer();
        await activePc.setLocalDescription(offer);
        await channel?.send({
          type: "broadcast",
          event: "offer",
          payload: { sdp: offer },
        });
      } catch (err) {
        options.onStateChange("error", err instanceof Error ? err.message : String(err));
      }
    })
    .on("broadcast", { event: "answer" }, async ({ payload }) => {
      if (stopped || !pc || !payload?.sdp) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        remoteDescSet = true;
        while (pendingIce.length > 0) {
          const c = pendingIce.shift()!;
          try {
            await pc.addIceCandidate(new RTCIceCandidate(c));
          } catch {}
        }
      } catch (err) {
        options.onStateChange("error", err instanceof Error ? err.message : String(err));
      }
    })
    .on("broadcast", { event: "ice" }, async ({ payload }) => {
      if (stopped || !pc || payload?.from !== "guest" || !payload?.candidate) return;
      if (!remoteDescSet) {
        pendingIce.push(payload.candidate);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
      } catch {
        // ignore late ICE candidate
      }
    });

  await new Promise<void>((resolve, reject) => {
    channel!.subscribe((status) => {
      if (status === "SUBSCRIBED") resolve();
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        reject(new Error("No se pudo conectar al canal de señalización Realtime."));
      }
    });
  });

  options.onStateChange("waiting");

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    for (const track of stream.getTracks()) {
      track.stop();
    }
    if (pc) {
      pc.close();
      pc = null;
    }
    if (channel && supabase) {
      await supabase.removeChannel(channel);
      channel = null;
    }
    if (vigemActive) {
      await remoteCoopStopGamepad().catch(() => {});
    }
    options.onGamepadConnected?.(false);
    options.onStateChange("disconnected");
  };

  // If the user clicks Windows' "Stop sharing" floating bar, clean up automatically
  const firstVideoTrack = stream.getVideoTracks()[0];
  if (firstVideoTrack) {
    firstVideoTrack.onended = () => {
      void stop();
    };
  }

  const replaceVideoWindow = async () => {
    if (stopped) return;
    const nextStream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 60, max: 60 } },
      audio: false,
    });
    const newVideoTrack = nextStream.getVideoTracks()[0];
    if (!newVideoTrack) return;

    const oldVideoTrack = stream.getVideoTracks()[0];
    if (pc) {
      const sender = pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender) {
        await sender.replaceTrack(newVideoTrack);
      }
    }
    if (oldVideoTrack) {
      oldVideoTrack.onended = null;
      stream.removeTrack(oldVideoTrack);
      oldVideoTrack.stop();
    }
    stream.addTrack(newVideoTrack);
    newVideoTrack.onended = () => {
      void stop();
    };
  };

  return {
    roomId: options.roomId,
    vigemActive,
    replaceVideoWindow,
    stop,
  };
}

export interface RemoteCoopGuestHandle {
  stop: () => Promise<void>;
}

export async function joinRemoteCoopGuest(options: {
  roomId: string;
  onStateChange: (state: RemoteCoopConnectionState, detail?: string) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onLocalGamepadName?: (name: string | null) => void;
}): Promise<RemoteCoopGuestHandle> {
  if (!supabase) {
    throw new Error("Supabase no está configurado.");
  }

  options.onStateChange("connecting");

  const pc = new RTCPeerConnection(RTC_CONFIG);
  let dc: RTCDataChannel | null = null;
  let stopped = false;
  let rafId: number | null = null;
  let lastSentKey = "";
  let lastSentTime = 0;
  let remoteDescSet = false;
  const pendingIce: RTCIceCandidateInit[] = [];

  pc.ondatachannel = (ev) => {
    if (ev.channel.label === "gamepad") {
      dc = ev.channel;
    }
  };

  const pollGamepad = () => {
    if (stopped) return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let activePad: Gamepad | null = null;
    for (const p of pads) {
      if (p && p.connected) {
        activePad = p;
        break;
      }
    }

    options.onLocalGamepadName?.(activePad ? activePad.id : null);

    if (activePad && dc && dc.readyState === "open") {
      const pkt = readStandardGamepadPacket(activePad);
      const key = `${pkt.b},${pkt.lt},${pkt.rt},${pkt.lx},${pkt.ly},${pkt.rx},${pkt.ry}`;
      const now = performance.now();
      if (key !== lastSentKey || now - lastSentTime >= 120) {
        lastSentKey = key;
        lastSentTime = now;
        try {
          dc.send(JSON.stringify(pkt));
        } catch {
          // ignore transient send error
        }
      }
    }

    rafId = window.requestAnimationFrame(pollGamepad);
  };

  pc.ontrack = (ev) => {
    if (ev.streams && ev.streams[0]) {
      options.onRemoteStream(ev.streams[0]);
    }
  };

  const channel = supabase.channel(`remote-coop:${options.roomId}`, {
    config: { broadcast: { self: false } },
  });

  pc.onicecandidate = (ev) => {
    if (ev.candidate && !stopped) {
      void channel.send({
        type: "broadcast",
        event: "ice",
        payload: { from: "guest", candidate: ev.candidate.toJSON() },
      });
    }
  };

  pc.onconnectionstatechange = () => {
    if (stopped) return;
    const st = pc.connectionState;
    if (st === "connected") {
      options.onStateChange("connected");
    } else if (st === "connecting") {
      options.onStateChange("connecting");
    } else if (st === "disconnected" || st === "failed" || st === "closed") {
      options.onStateChange("disconnected", "La sesión con el anfitrión terminó.");
    }
  };

  channel
    .on("broadcast", { event: "offer" }, async ({ payload }) => {
      if (stopped || !payload?.sdp) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        remoteDescSet = true;
        while (pendingIce.length > 0) {
          const c = pendingIce.shift()!;
          try {
            await pc.addIceCandidate(new RTCIceCandidate(c));
          } catch {}
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await channel.send({
          type: "broadcast",
          event: "answer",
          payload: { sdp: answer },
        });
      } catch (err) {
        options.onStateChange("error", err instanceof Error ? err.message : String(err));
      }
    })
    .on("broadcast", { event: "ice" }, async ({ payload }) => {
      if (stopped || payload?.from !== "host" || !payload?.candidate) return;
      if (!remoteDescSet) {
        pendingIce.push(payload.candidate);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
      } catch {
        // ignore late ICE candidate
      }
    });

  await new Promise<void>((resolve, reject) => {
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") resolve();
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        reject(new Error("No se pudo conectar al canal de señalización Realtime."));
      }
    });
  });

  // Notify host that guest is subscribed and ready to receive the WebRTC offer
  await channel.send({
    type: "broadcast",
    event: "guest-ready",
    payload: { ts: Date.now() },
  });

  rafId = window.requestAnimationFrame(pollGamepad);

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    try {
      dc?.close();
    } catch {}
    pc.close();
    if (supabase) {
      await supabase.removeChannel(channel);
    }
    options.onStateChange("disconnected");
  };

  return { stop };
}
