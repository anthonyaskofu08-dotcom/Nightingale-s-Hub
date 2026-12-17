import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Room, RoomEvent, Track, type RemoteParticipant, type RemoteTrack, type TrackPublication } from 'livekit-client';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { requireSupabase } from '../../services/supabase/client';
import '../../styles/live-classroom.css';
import { Button, Card } from '../../components/ui/Primitives';

type ChatMessage = { id: string; sender_id: string; body: string; created_at: string };

type Props = {
  sessionId?: string;
  independentClassId?: string;
  title: string;
  onClose: () => void;
};

export default function LiveClassroom({ sessionId, independentClassId, title, onClose }: Props) {
  const classId = independentClassId || sessionId || '';
  const isIndependentClass = Boolean(independentClassId);
  const messageTable = isIndependentClass ? 'independent_class_messages' : 'institution_class_messages';
  const messageForeignKey = isIndependentClass ? 'class_id' : 'session_id';
  const videoGridRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<Room | null>(null);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [muted, setMuted] = useState(true);
  const [cameraOff, setCameraOff] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [participantCount, setParticipantCount] = useState(1);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [message, setMessage] = useState('');
  const [userId, setUserId] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  const removeTrackElement = useCallback((track: RemoteTrack | Track) => {
    track.detach().forEach((element) => element.parentElement?.remove());
  }, []);

  const addTrackElement = useCallback((track: RemoteTrack | Track, participantName: string) => {
    if (!videoGridRef.current || !audioRef.current) return;
    const element = track.attach();
    if (track.kind === Track.Kind.Audio) {
      element.autoplay = true;
      audioRef.current.appendChild(element);
      return;
    }
    const tile = document.createElement('div');
    tile.className = 'live-classroom-video-tile';
    tile.dataset.participant = participantName;
    const video = element as HTMLVideoElement;
    video.autoplay = true;
    video.playsInline = true;
    video.style.width = '100%';
    video.style.height = '100%';
    video.style.objectFit = 'cover';
    tile.appendChild(video);
    const label = document.createElement('span');
    label.className = 'live-classroom-video-label';
    label.textContent = participantName;
    tile.appendChild(label);
    videoGridRef.current.appendChild(tile);
  }, []);

  const closeAttendance = useCallback(async () => {
    const client = requireSupabase();
    if (independentClassId) {
      await client.functions.invoke('create-live-classroom-token', {
        body: { independent_class_id: independentClassId, action: 'leave' },
      });
    } else if (sessionId) {
      await client.rpc('end_classroom_attendance', { p_session_id: sessionId });
    }
  }, [independentClassId, sessionId]);

  const leave = useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) {
      room.removeAllListeners();
      await room.disconnect();
    }
    try {
      await closeAttendance();
    } catch {
      // The attendance record may already have been closed by a reconnect or timeout.
    }
    setConnected(false);
    onClose();
  }, [closeAttendance, onClose]);

  useEffect(() => {
    let active = true;
    let channel: RealtimeChannel | null = null;
    async function join() {
      if (!classId) {
        setError('A valid class is required.');
        return;
      }
      setConnecting(true);
      setError('');
      try {
        const client = requireSupabase();
        const { data: auth, error: authError } = await client.auth.getUser();
        if (authError) throw authError;
        if (!auth.user) throw new Error('Sign in to join this class.');
        if (!active) return;
        setUserId(auth.user.id);

        if (!isIndependentClass) {
          const { data: attendance, error: attendanceError } = await client.rpc('start_classroom_attendance', { p_session_id: classId });
          if (attendanceError) throw attendanceError;
          if (!attendance) throw new Error('Attendance could not be recorded.');
        }

        const tokenBody = isIndependentClass
          ? { independent_class_id: classId, action: 'join' }
          : { session_id: classId };
        const { data: credentials, error: tokenError } = await client.functions.invoke('create-live-classroom-token', { body: tokenBody });
        if (tokenError) throw tokenError;
        if (!credentials?.token || !credentials?.server_url) throw new Error(credentials?.error || 'Live classroom credentials are unavailable.');

        const room = new Room({ adaptiveStream: true, dynacast: true });
        roomRef.current = room;
        room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _publication: TrackPublication, participant: RemoteParticipant) => {
          addTrackElement(track, participant.name || participant.identity);
        });
        room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => removeTrackElement(track));
        room.on(RoomEvent.LocalTrackPublished, (publication) => {
          if (publication.track && publication.track.kind !== Track.Kind.Audio) addTrackElement(publication.track, 'You');
        });
        room.on(RoomEvent.LocalTrackUnpublished, (publication) => {
          if (publication.track && publication.track.kind !== Track.Kind.Audio) removeTrackElement(publication.track);
        });
        room.on(RoomEvent.ParticipantConnected, () => setParticipantCount(room.remoteParticipants.size + 1));
        room.on(RoomEvent.ParticipantDisconnected, () => setParticipantCount(room.remoteParticipants.size + 1));
        room.on(RoomEvent.Disconnected, () => {
          if (active) setConnected(false);
          void closeAttendance();
        });

        await room.connect(credentials.server_url, credentials.token);
        if (!active) {
          await room.disconnect();
          return;
        }
        await room.localParticipant.setCameraEnabled(false);
        await room.localParticipant.setMicrophoneEnabled(false);
        for (const publication of room.localParticipant.videoTrackPublications.values()) {
          if (publication.track) addTrackElement(publication.track, 'You');
        }
        setParticipantCount(room.remoteParticipants.size + 1);
        setConnected(true);

        const { data: priorMessages, error: historyError } = await client
          .from(messageTable)
          .select('id,sender_id,body,created_at')
          .eq(messageForeignKey, classId)
          .is('deleted_at', null)
          .order('created_at', { ascending: true })
          .limit(100);
        if (historyError) throw historyError;
        if (active) setMessages((priorMessages ?? []) as ChatMessage[]);

        channel = client.channel('classroom-chat-' + classId)
          .on('postgres_changes', {
            event: 'INSERT',
            schema: 'public',
            table: messageTable,
            filter: messageForeignKey + '=eq.' + classId,
          }, (payload) => {
            const incoming = payload.new as ChatMessage;
            if (active) setMessages((current) => current.some((row) => row.id === incoming.id) ? current : [...current, incoming]);
          })
          .subscribe();
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'The live classroom could not be opened.');
        if (roomRef.current) {
          await roomRef.current.disconnect();
          roomRef.current = null;
        }
        try {
          await closeAttendance();
        } catch {
          // Ignore attendance cleanup errors when joining did not complete.
        }
      } finally {
        if (active) setConnecting(false);
      }
    }
    void join();
    return () => {
      active = false;
      if (channel) void requireSupabase().removeChannel(channel);
      const room = roomRef.current;
      roomRef.current = null;
      if (room) {
        room.removeAllListeners();
        void room.disconnect();
      }
      void closeAttendance();
    };
  }, [addTrackElement, classId, closeAttendance, isIndependentClass, messageForeignKey, messageTable, removeTrackElement]);

  async function toggleMicrophone() {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.localParticipant.setMicrophoneEnabled(muted);
      setMuted(!muted);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Microphone permission failed.'); }
  }

  async function toggleCamera() {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.localParticipant.setCameraEnabled(cameraOff);
      setCameraOff(!cameraOff);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Camera permission failed.'); }
  }

  async function toggleScreenShare() {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.localParticipant.setScreenShareEnabled(!sharing);
      setSharing(!sharing);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Screen sharing could not be started.'); }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = message.trim();
    if (!body || !userId || !classId || sending) return;
    setSending(true);
    setError('');
    try {
      const client = requireSupabase();
      if (isIndependentClass) {
        const { error: sendError } = await client.from('independent_class_messages').insert({
          class_id: classId,
          sender_id: userId,
          body,
        });
        if (sendError) throw sendError;
      } else {
        const { data: session, error: sessionError } = await client
          .from('institution_class_sessions')
          .select('institution_id')
          .eq('id', classId)
          .single();
        if (sessionError || !session?.institution_id) throw sessionError || new Error('Class institution could not be checked.');
        const { error: sendError } = await client.from('institution_class_messages').insert({
          session_id: classId,
          institution_id: session.institution_id,
          sender_id: userId,
          body,
        });
        if (sendError) throw sendError;
      }
      setMessage('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Your message could not be sent.'); }
    finally { setSending(false); }
  }

  return <div className="live-classroom-overlay" role="dialog" aria-modal="true" aria-label={title}>
    <div className="live-classroom-shell">
      <header className="live-classroom-header"><div><strong>{title}</strong><small>{connected ? participantCount + ' participant(s) connected' : connecting ? 'Connecting…' : 'Disconnected'}</small></div><Button onClick={() => void leave()} variant="secondary">Leave class</Button></header>
      {error && <p role="alert" className="identity-error">{error}</p>}
      <div className="live-classroom-layout">
        <section className="live-classroom-stage">
          {connecting && <Card><p role="status">Connecting to the live classroom…</p></Card>}
          {!connecting && !connected && <Card><p>The live classroom is not connected.</p><Button onClick={() => window.location.reload()}>Reload classroom</Button></Card>}
          <div ref={videoGridRef} className="live-classroom-video-grid" aria-label="Class participants" />
          <div ref={audioRef} className="live-classroom-audio" aria-hidden="true" />
          <div className="live-classroom-controls">
            <Button disabled={!connected} onClick={() => void toggleMicrophone()}>{muted ? 'Turn microphone on' : 'Mute microphone'}</Button>
            <Button disabled={!connected} onClick={() => void toggleCamera()}>{cameraOff ? 'Turn camera on' : 'Turn camera off'}</Button>
            <Button disabled={!connected} onClick={() => void toggleScreenShare()}>{sharing ? 'Stop sharing' : 'Share screen'}</Button>
          </div>
        </section>
        <aside className="live-classroom-chat">
          <h3>Class chat</h3>
          <div className="live-classroom-messages" aria-live="polite">{messages.map((row) => <article key={row.id} className={row.sender_id === userId ? 'mine' : ''}><small>{row.sender_id === userId ? 'You' : 'Class participant'} · {new Date(row.created_at).toLocaleTimeString()}</small><p>{row.body}</p></article>)}</div>
          <form onSubmit={(event) => void sendMessage(event)}><textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={2} maxLength={2000} placeholder="Send a class message…" disabled={!connected}/><Button type="submit" disabled={!connected || sending || !message.trim()}>Send</Button></form>
        </aside>
      </div>
    </div>
  </div>;
}
