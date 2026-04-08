import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Send, User as UserIcon, Phone, PhoneIncoming, Menu, X, Globe, MessageCircle, Mic, Square, Settings, Sun, Moon, Check } from 'lucide-react'
import useWebSocketLib, { ReadyState } from 'react-use-websocket'

const useWebSocket = typeof useWebSocketLib === 'function' ? useWebSocketLib : (useWebSocketLib as any)?.default;

const API_BASE = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';
const WS_BASE = import.meta.env.VITE_WS_URL || 'ws://127.0.0.1:8000';

function App() {
  const [messages, setMessages] = useState<{
    id: number,
    user: string, 
    message: string, 
    user_avatar?: string, 
    message_type?: 'text' | 'image' | 'video' | 'file' | 'voice',
    file_name?: string,
    target_user?: string,
    reactions?: Record<string, string[]>,
    timestamp?: string
  }[]>([])
  const [onlineUsers, setOnlineUsers] = useState<{username: string, avatar: string | null}[]>([])
  const [inputMessage, setInputMessage] = useState('')
  const [username, setUsername] = useState('')
  const [bio, setBio] = useState('')
  const [isJoined, setIsJoined] = useState(false)
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [activeChat, setActiveChat] = useState<string | null>(null) // null = Global Lounge
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('amber-theme') as any) || 'light')
  
  // Settings Form State
  const [settingsName, setSettingsName] = useState('')
  const [settingsBio, setSettingsBio] = useState('')
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false)

  // Typing state
  const [typingUsers, setTypingUsers] = useState<Record<string, boolean>>({})
  const typingTimeoutRef = useRef<any>(null)
  
  // Voice state
  const [isRecording, setIsRecording] = useState(false)
  const [recordingTime, setRecordingTime] = useState(0)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const timerRef = useRef<any>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const profilePicInputRef = useRef<HTMLInputElement>(null)
  const settingsPicInputRef = useRef<HTMLInputElement>(null)

  // WebRTC State
  const [callStatus, setCallStatus] = useState<'IDLE'|'RINGING'|'IN_CALL'>('IDLE')
  const [incomingCallFrom, setIncomingCallFrom] = useState('')
  const [activeCallUser, setActiveCallUser] = useState('')
  
  const peerConnection = useRef<RTCPeerConnection | null>(null)
  const localStream = useRef<MediaStream | null>(null)
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null)
  const pendingOffer = useRef<RTCSessionDescriptionInit | null>(null)

  const socketUrl = `${WS_BASE}/ws/chat/`
  const { sendMessage, lastMessage, readyState } = useWebSocket(isJoined ? socketUrl : null)

  // Theme management
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('amber-theme', theme);
  }, [theme])

  // Fetch History
  useEffect(() => {
    if (isJoined) {
      fetchHistory();
    }
  }, [isJoined, activeChat])

  const fetchHistory = async () => {
    const url = activeChat 
      ? `${API_BASE}/api/chat/messages/?me=${username}&with=${activeChat}`
      : `${API_BASE}/api/chat/messages/`;
    
    try {
      const resp = await fetch(url);
      const data = await resp.json();
      setMessages(data);
    } catch (err) {
      console.error("Failed to fetch history", err);
    }
  }

  useEffect(() => {
    if (lastMessage !== null) {
      const data = JSON.parse(lastMessage.data)
      const action = data.action || 'chat_message'

      if (action === 'chat_message') {
        const isGlobalMessage = !data.target_user && !activeChat;
        const isRelatedDM = activeChat && (
          (data.user === activeChat && data.target_user === username) ||
          (data.user === username && data.target_user === activeChat)
        );

        if (isGlobalMessage || isRelatedDM) {
          setMessages((prev) => [...prev, data])
          setTypingUsers(prev => ({ ...prev, [data.user]: false }))
        }
      } else if (action === 'typing_status') {
        if (data.username !== username) {
           setTypingUsers(prev => ({ ...prev, [data.username]: data.is_typing }));
        }
      } else if (action === 'reaction_update') {
        setMessages(prev => prev.map(msg => 
          msg.id === data.message_id ? { ...msg, reactions: data.reactions } : msg
        ));
      } else if (action === 'user_list') {
        setOnlineUsers(data.users)
      } else if (action === 'webrtc_signal') {
        const targetUser = data.target_user;
        if (targetUser === username) handleSignalingData(data);
      }
    }
  }, [lastMessage, username, activeChat])

  useEffect(() => {
    if (isJoined && readyState === ReadyState.OPEN) {
      sendMessage(JSON.stringify({
        action: 'user_status',
        username: username
      }))
    }
  }, [isJoined, readyState, username, sendMessage])

  // Typing logic
  const handleTyping = () => {
    if (readyState !== ReadyState.OPEN) return;
    sendMessage(JSON.stringify({ action: 'typing_status', username, is_typing: true, target_user: activeChat }));
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      sendMessage(JSON.stringify({ action: 'typing_status', username, is_typing: false, target_user: activeChat }));
    }, 2000);
  }

  // Voice recording
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder; audioChunksRef.current = [];
      mediaRecorder.ondataavailable = (e) => audioChunksRef.current.push(e.data);
      mediaRecorder.onstop = async () => {
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        await uploadVoiceNote(blob);
        stream.getTracks().forEach(t => t.stop());
      };
      mediaRecorder.start(); setIsRecording(true); setRecordingTime(0);
      timerRef.current = setInterval(() => setRecordingTime(p => p + 1), 1000);
    } catch (e) { alert("Mic required"); }
  }

  const stopRecording = () => {
    if (mediaRecorderRef.current) { mediaRecorderRef.current.stop(); setIsRecording(false); if (timerRef.current) clearInterval(timerRef.current); }
  }

  const uploadVoiceNote = async (blob: Blob) => {
    setIsUploading(true);
    const fd = new FormData(); fd.append('file', blob, 'vn.webm');
    try {
      const r = await fetch(`${API_BASE}/api/chat/upload/`, { method: 'POST', body: fd });
      const d = await r.json();
      if (d.file_url) sendMessage(JSON.stringify({ action: 'chat_message', message: d.file_url, user: username, user_avatar: avatarUrl, message_type: 'voice', target_user: activeChat }));
    } finally { setIsUploading(false); }
  }

  // Reactions
  const handleReact = (msgId: number, emoji: string) => {
    sendMessage(JSON.stringify({ action: 'message_reaction', message_id: msgId, emoji, username, target_user: activeChat }));
  }

  // Profile Update
  const updateProfile = async () => {
    setIsUpdatingProfile(true);
    const fd = new FormData();
    fd.append('username', settingsName);
    fd.append('bio', settingsBio);
    if (settingsPicInputRef.current?.files?.[0]) {
      fd.append('avatar', settingsPicInputRef.current.files[0]);
    }

    try {
      const r = await fetch(`${API_BASE}/api/users/profile/update/${username}/`, {
        method: 'POST',
        body: fd
      });
      const d = await r.json();
      if (d.username) {
        setUsername(d.username);
        setBio(d.bio);
        if (d.avatar) setAvatarUrl(d.avatar.startsWith('http') ? d.avatar : `${API_BASE}${d.avatar}`);
        setIsSettingsOpen(false);
      }
    } catch (err) {
      alert("Failed to update profile");
    } finally {
      setIsUpdatingProfile(false);
    }
  }

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username.trim()) return
    const fd = new FormData(); fd.append('username', username);
    if (profilePicInputRef.current?.files?.[0]) fd.append('avatar', profilePicInputRef.current.files[0])
    try {
      const r = await fetch(`${API_BASE}/api/users/join/`, { method: 'POST', body: fd });
      const d = await r.json();
      if (d.avatar) setAvatarUrl(d.avatar.startsWith('http') ? d.avatar : `${API_BASE}${d.avatar}`);
      if (d.bio) setBio(d.bio);
      setSettingsName(d.username);
      setSettingsBio(d.bio || '');
      setIsJoined(true);
    } catch (e) { setIsJoined(true); }
  }

  const handleSendMessage = (e: any) => {
    e.preventDefault(); if (!inputMessage.trim() || readyState !== ReadyState.OPEN) return;
    sendMessage(JSON.stringify({ action: 'chat_message', message: inputMessage, user: username, user_avatar: avatarUrl, target_user: activeChat }));
    setInputMessage('');
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return;
    setIsUploading(true); const fd = new FormData(); fd.append('file', f);
    try {
      const r = await fetch(`${API_BASE}/api/chat/upload/`, { method: 'POST', body: fd });
      const d = await r.json();
      if (d.file_url) sendMessage(JSON.stringify({ action: 'chat_message', message: d.file_url, user: username, user_avatar: avatarUrl, target_user: activeChat, message_type: f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : 'file', file_name: d.file_name }));
    } finally { setIsUploading(false); }
  }

  // Signaling code
  const handleSignalingData = async (data: any) => {
    const { webrtc_type, caller_user } = data;
    if (webrtc_type === 'offer') { setIncomingCallFrom(caller_user); pendingOffer.current = data.sdp; setCallStatus('RINGING'); }
    else if (webrtc_type === 'answer' && peerConnection.current) await peerConnection.current.setRemoteDescription(new RTCSessionDescription(data.sdp));
    else if (webrtc_type === 'candidate' && peerConnection.current?.remoteDescription) await peerConnection.current.addIceCandidate(new RTCIceCandidate(data.candidate));
    else if (webrtc_type === 'end_call') endCallLocally();
  }
  const endCallLocally = () => { if (peerConnection.current) { peerConnection.current.close(); peerConnection.current = null; } if (localStream.current) { localStream.current.getTracks().forEach(t => t.stop()); localStream.current = null; } setCallStatus('IDLE'); setActiveCallUser(''); setIncomingCallFrom(''); }
  const startCall = async (targetUser: string) => {
    setCallStatus('IN_CALL'); setActiveCallUser(targetUser);
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    pc.onicecandidate = (e) => { if (e.candidate) sendMessage(JSON.stringify({ action: 'webrtc_signal', caller_user: username, target_user: targetUser, webrtc_type: 'candidate', candidate: e.candidate })) };
    pc.ontrack = (e) => { if (remoteAudioRef.current) remoteAudioRef.current.srcObject = e.streams[0]; };
    peerConnection.current = pc;
    try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); localStream.current = s; s.getTracks().forEach(t => pc.addTrack(t, s)); } catch (e) {}
    const o = await pc.createOffer(); await pc.setLocalDescription(o);
    sendMessage(JSON.stringify({ action: 'webrtc_signal', caller_user: username, target_user: targetUser, webrtc_type: 'offer', sdp: o }));
  }
  const acceptCall = async () => {
    const targetUser = incomingCallFrom; setCallStatus('IN_CALL'); setActiveCallUser(targetUser);
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    pc.onicecandidate = (e) => { if (e.candidate) sendMessage(JSON.stringify({ action: 'webrtc_signal', caller_user: username, target_user: targetUser, webrtc_type: 'candidate', candidate: e.candidate })) };
    pc.ontrack = (e) => { if (remoteAudioRef.current) remoteAudioRef.current.srcObject = e.streams[0]; };
    peerConnection.current = pc;
    try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); localStream.current = s; s.getTracks().forEach(t => pc.addTrack(t, s)); } catch (e) {}
    await pc.setRemoteDescription(new RTCSessionDescription(pendingOffer.current!));
    const a = await pc.createAnswer(); await pc.setLocalDescription(a);
    sendMessage(JSON.stringify({ action: 'webrtc_signal', caller_user: username, target_user: targetUser, webrtc_type: 'answer', sdp: a }));
    pendingOffer.current = null;
  }

  const formatTime = (s: number) => `${Math.floor(s/60)}:${(s%60).toString().padStart(2,'0')}`;

  if (!isJoined) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[var(--amber-bg)]">
        <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="bg-[var(--chat-bg)] p-8 rounded-[2.5rem] shadow-glow-accent max-w-md w-full mx-4 border border-[var(--border-color)]">
          <h1 className="text-4xl font-black text-[var(--amber-primary)] mb-2 text-center">AmberChat</h1>
          <p className="text-[var(--amber-text)] opacity-40 text-center mb-10 font-bold uppercase tracking-widest text-xs">Enter the Warmth</p>
          <form onSubmit={handleJoin} className="space-y-8">
            <div className="flex flex-col items-center">
              <div onClick={() => profilePicInputRef.current?.click()} className="w-28 h-28 rounded-full bg-[var(--amber-bg)] border-4 border-[var(--border-color)] flex items-center justify-center cursor-pointer hover:border-[var(--amber-primary)] transition-all overflow-hidden relative group">
                <input type="file" ref={profilePicInputRef} className="hidden" accept="image/*" onChange={(e) => {
                  const f = e.target.files?.[0]; if (f) { const r = new FileReader(); r.onload = (ev) => setAvatarUrl(ev.target?.result as string); r.readAsDataURL(f); }
                }}/>
                {avatarUrl ? <img src={avatarUrl} className="w-full h-full object-cover" /> : <UserIcon size={44} className="text-[var(--amber-text)] opacity-20" />}
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"><span className="text-white text-xs font-bold uppercase tracking-widest">Selfie</span></div>
              </div>
            </div>
            <input type="text" placeholder="Identity..." value={username} onChange={(e) => setUsername(e.target.value)} className="w-full p-5 rounded-2xl bg-[var(--amber-bg)] border border-[var(--border-color)] focus:outline-none focus:ring-2 focus:ring-[var(--amber-primary)] text-[var(--amber-text)] font-bold text-center transition-colors hover:border-[var(--amber-primary)]/50" autoFocus />
            <button type="submit" className="w-full bg-[var(--amber-primary)] text-white p-5 rounded-2xl font-black hover:bg-[var(--amber-accent)] transition-all shadow-glow-primary transform active:scale-95 uppercase tracking-widest">Ignite</button>
          </form>
        </motion.div>
      </div>
    )
  }

  const currentTypingUsers = Object.entries(typingUsers).filter(([name, isT]) => isT && name !== username);

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--chat-bg)]">
      <audio ref={remoteAudioRef} autoPlay />

      <AnimatePresence>
        {(isSidebarOpen || window.innerWidth >= 768) && (
          <>
            {isSidebarOpen && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setIsSidebarOpen(false)} className="fixed inset-0 bg-black/40 backdrop-blur-md z-30 md:hidden" />}
            <motion.div initial={window.innerWidth < 768 ? { x: -320 } : undefined} animate={{ x: 0 }} exit={window.innerWidth < 768 ? { x: -320 } : undefined} className="fixed md:relative z-40 w-80 h-full bg-[var(--sidebar-bg)] backdrop-blur-xl border-r border-[var(--border-color)] flex flex-col p-6 shadow-2xl">
              <div className="flex justify-between items-center mb-8">
                <h2 className="text-2xl font-black text-[var(--amber-primary)] uppercase tracking-tighter">AmberChat</h2>
                <button onClick={() => setIsSidebarOpen(false)} className="p-2 text-[var(--amber-text)] md:hidden"><X size={24} /></button>
              </div>

              <div className="mb-6 space-y-2">
                 <button onClick={() => { setActiveChat(null); setIsSidebarOpen(false); }} className={`w-full flex items-center gap-3 p-4 rounded-2xl transition-all ${!activeChat ? 'bg-[var(--amber-primary)] text-white shadow-glow-primary' : 'hover:bg-[var(--amber-primary)]/10 text-[var(--amber-text)] font-bold'}`}><Globe size={20} /><span>Lounge</span></button>
              </div>
              
              <div className="flex-1 overflow-y-auto pr-2 space-y-2">
                <h3 className="text-[10px] uppercase tracking-[0.3em] font-black text-[var(--amber-text)] opacity-30 mb-6 flex items-center gap-2 px-2">Neighbors</h3>
                {onlineUsers.filter(u => u.username !== username).map((u) => (
                  <div key={u.username} onClick={() => { setActiveChat(u.username); setIsSidebarOpen(false); }} className={`flex items-center gap-4 p-4 rounded-2xl cursor-pointer group transition-all ${activeChat === u.username ? 'bg-[var(--amber-primary)]/10 border-l-4 border-[var(--amber-primary)] shadow-sm' : 'hover:bg-[var(--amber-primary)]/5'}`}>
                    <div className="relative">
                      <div className="w-12 h-12 rounded-2xl bg-[var(--amber-primary)]/10 flex items-center justify-center text-[var(--amber-primary)] overflow-hidden">
                        {u.avatar ? <img src={u.avatar.startsWith('http') ? u.avatar : `http://127.0.0.1:8000${u.avatar}`} className="w-full h-full object-cover" /> : <UserIcon size={20} className="opacity-20" />}
                      </div>
                      <div className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-green-500 border-2 border-[var(--chat-bg)] rounded-full shadow-lg" />
                    </div>
                    <div className="flex-1 overflow-hidden">
                      <div className="font-bold text-[var(--amber-text)] group-hover:text-[var(--amber-primary)] truncate">{u.username}</div>
                      <div className="text-[10px] text-[var(--amber-text)] opacity-40 font-bold">
                        {typingUsers[u.username] ? <span className="text-[var(--amber-primary)] animate-pulse">compositing...</span> : <span>available</span>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              
              <div className="mt-6 pt-6 border-t border-[var(--border-color)]">
                <div onClick={() => { setSettingsName(username); setSettingsBio(bio); setIsSettingsOpen(true); }} className="flex items-center gap-3 p-4 bg-[var(--amber-primary)]/5 rounded-2xl border border-[var(--amber-primary)]/10 cursor-pointer group hover:bg-[var(--amber-primary)]/10 transition-colors">
                   <div className="w-12 h-12 rounded-2xl bg-[var(--amber-primary)]/20 flex items-center justify-center text-[var(--amber-primary)] overflow-hidden shadow-sm">
                      {avatarUrl ? <img src={avatarUrl} className="w-full h-full object-cover" /> : <UserIcon size={24} />}
                   </div>
                   <div className="flex-1 overflow-hidden">
                      <div className="text-xs font-black text-[var(--amber-text)] truncate group-hover:text-[var(--amber-primary)] transition-colors">{username}</div>
                      <div className="text-[9px] text-[var(--amber-primary)] font-black uppercase tracking-widest flex items-center gap-1">Settings <Settings size={10} className="group-hover:rotate-90 transition-transform" /></div>
                   </div>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <div className="flex-1 flex flex-col overflow-hidden relative">
        {/* Header */}
        <div className="flex items-center justify-between p-4 md:p-8 border-b border-[var(--border-color)] z-20 bg-[var(--chat-bg)]/80 backdrop-blur-xl">
          <div className="flex items-center gap-6">
            <button onClick={() => setIsSidebarOpen(true)} className="p-2 text-[var(--amber-primary)] md:hidden"><Menu size={24} /></button>
            <div className="flex flex-col">
              <h1 className="text-2xl font-black text-[var(--amber-primary)] flex items-center gap-3">
                {activeChat ? <><MessageCircle size={24} className="text-[var(--amber-accent)]" />{activeChat}</> : <><Globe size={24} className="text-[var(--amber-accent)]" />Global Hearth</>}
              </h1>
              <div className="text-[10px] font-black text-[var(--amber-text)] opacity-20 tracking-[0.4em] uppercase mt-1">
                 {activeChat ? 'End-to-end encrypted' : 'Ambient broadcast'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-4">
             {activeChat && <button onClick={() => startCall(activeChat)} className="p-4 bg-[var(--amber-primary)]/10 text-[var(--amber-primary)] rounded-[1.5rem] hover:bg-[var(--amber-primary)] hover:text-white transition-all shadow-glow-primary"><Phone size={22} /></button>}
             <button onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} className="p-4 bg-[var(--amber-primary)]/10 text-[var(--amber-primary)] rounded-[1.5rem] hover:bg-[var(--amber-primary)] hover:text-white transition-all">
                {theme === 'light' ? <Moon size={22} /> : <Sun size={22} />}
             </button>
             <div className="hidden sm:block w-14 h-14 rounded-3xl bg-[var(--amber-bg)] border-2 border-[var(--border-color)] overflow-hidden shadow-2xl">
                {avatarUrl ? <img src={avatarUrl} className="w-full h-full object-cover" /> : <UserIcon size={28} className="text-[var(--amber-primary)] opacity-10" />}
             </div>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 p-6 md:p-10 overflow-y-auto space-y-10 pb-36 scroll-smooth">
          {messages.map((m: any, idx) => {
            const isMe = m.user === username;
            return (
              <motion.div key={idx} initial={{ opacity: 0, scale: 0.98, y: 15 }} animate={{ opacity: 1, scale: 1, y: 0 }} className={`flex ${isMe ? 'flex-row-reverse' : 'flex-row'} items-end gap-5 group`}>
                <div className="w-11 h-11 rounded-[1.25rem] bg-[var(--amber-bg)] border border-[var(--border-color)] flex-shrink-0 mb-1 overflow-hidden shadow-lg">
                  {m.user_avatar ? <img src={m.user_avatar} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center font-black text-[var(--amber-primary)] text-sm uppercase">{m.user.substring(0, 1)}</div>}
                </div>
                
                <div className="flex flex-col space-y-2 max-w-[85%] md:max-w-[75%]">
                  {!isMe && <div className="text-[11px] font-black text-[var(--amber-accent)] ml-3 uppercase tracking-widest">{m.user}</div>}
                  
                  <div className={`relative p-5 md:p-6 rounded-[2rem] shadow-xl ${isMe ? 'bg-[var(--msg-me-bg)] text-white rounded-tr-sm shadow-glow-primary' : 'bg-[var(--msg-other-bg)] text-[var(--amber-text)] rounded-tl-sm border border-[var(--border-color)]'}`}>
                    
                    {m.message_type === 'image' || (m.message && m.message.match(/\.(jpeg|jpg|gif|png)$/i)) ? (
                      <img src={m.message} className="rounded-2xl max-w-full hover:scale-[1.01] transition-transform" onClick={() => window.open(m.message)} />
                    ) : m.message_type === 'video' || (m.message && m.message.match(/\.(mp4|webm|ogg)$/i)) ? (
                      <video src={m.message} controls className="rounded-2xl max-w-full" />
                    ) : m.message_type === 'voice' ? (
                      <div className="flex items-center gap-5 pr-6">
                         <div className={`p-3 rounded-2xl ${isMe ? 'bg-white/20' : 'bg-[var(--amber-primary)]/20 text-[var(--amber-primary)]'}`}><Mic size={22} /></div>
                         <div className="flex-1 flex flex-col gap-2">
                            <div className="h-1.5 bg-current opacity-10 rounded-full w-full overflow-hidden"><div className="h-full bg-current w-1/4 rounded-full" /></div>
                            <audio src={m.message} id={`audio-${m.id}`} className="hidden" />
                            <div className="flex justify-between text-[10px] font-black uppercase tracking-tighter">
                               <button onClick={() => { const el = document.getElementById(`audio-${m.id}`) as HTMLAudioElement; el.paused ? el.play() : el.pause(); }} className="hover:opacity-60">Listen Note</button>
                               <span className="opacity-40">Recorded</span>
                            </div>
                         </div>
                      </div>
                    ) : m.message_type === 'file' ? (
                       <a href={m.message} target="_blank" className="flex items-center gap-4 p-3 bg-black/5 rounded-2xl hover:bg-black/10">
                          <Check size={20} className="text-[var(--amber-primary)]" />
                          <div className="overflow-hidden"><div className="text-sm font-black truncate">{m.file_name || 'File'}</div><div className="text-[10px] font-bold opacity-40 uppercase">Download</div></div>
                       </a>
                    ) : (
                      <p className="text-sm md:text-lg leading-relaxed font-semibold">{m.message}</p>
                    )}

                    {m.reactions && Object.keys(m.reactions).length > 0 && (
                      <div className={`flex flex-wrap gap-2 mt-4 ${isMe ? 'justify-end' : 'justify-start'}`}>
                        {Object.entries(m.reactions).map(([e, u]) => (
                          <button key={e} onClick={() => handleReact(m.id, e)} className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-black border transition-all ${((u as string[]).includes(username)) ? 'bg-white text-[var(--amber-primary)] border-white shadow-lg scale-105' : 'bg-transparent text-[var(--amber-text)] border-[var(--border-color)]'}`}>
                            <span>{e}</span><span>{(u as string[]).length}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    <div className={`absolute top-0 opacity-0 group-hover:opacity-100 transition-all z-10 flex gap-2 p-1.5 bg-[var(--chat-bg)] border border-[var(--border-color)] rounded-full shadow-2xl ${isMe ? '-left-16' : '-right-16'}`}>
                       {['❤️', '👍', '😂', '🔥', '✨'].map(e => <button key={e} onClick={() => handleReact(m.id, e)} className="hover:scale-150 transition-transform p-1 text-xl">{e}</button>)}
                    </div>

                    <div className={`text-[9px] mt-4 font-black opacity-30 uppercase tracking-[0.2em] ${isMe ? 'text-right' : 'text-left'}`}>
                       {m.timestamp ? new Date(m.timestamp).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : 'Igniting...'}
                    </div>
                  </div>
                </div>
              </motion.div>
            )
          })}
        </div>

        {/* Typing Notification */}
        <AnimatePresence>
           {currentTypingUsers.length > 0 && (
             <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} className="absolute bottom-28 left-6 md:left-12 flex items-center gap-3 z-10">
                 <div className="flex gap-1.5">
                    <div className="w-2 h-2 bg-[var(--amber-primary)] rounded-full animate-bounce [animation-delay:-0.3s]" />
                    <div className="w-2 h-2 bg-[var(--amber-primary)] rounded-full animate-bounce [animation-delay:-0.15s]" />
                    <div className="w-2 h-2 bg-[var(--amber-primary)] rounded-full animate-bounce" />
                 </div>
                 <span className="text-[11px] font-black text-[var(--amber-primary)] uppercase tracking-widest">{currentTypingUsers[0][0]} is manifesting a reply...</span>
             </motion.div>
           )}
        </AnimatePresence>

        {/* Input Bar */}
        <div className="absolute bottom-0 left-0 right-0 p-4 md:p-10 bg-gradient-to-t from-[var(--chat-bg)] via-[var(--chat-bg)] to-transparent pointer-events-none">
           <div className="max-w-5xl mx-auto pointer-events-auto">
              <div className="flex gap-3 md:gap-5 bg-[var(--chat-bg)] p-3 md:p-5 rounded-[2.5rem] border border-[var(--border-color)] shadow-2xl items-center">
                 <button onClick={() => fileInputRef.current?.click()} className="p-4 text-[var(--amber-primary)] hover:bg-[var(--amber-primary)]/5 rounded-2xl transition-all"><X size={28} className="rotate-45" /><input type="file" ref={fileInputRef} className="hidden" onChange={handleFileUpload} /></button>
                 
                 {isRecording ? (
                   <div className="flex-1 flex items-center gap-6 px-6 h-14 bg-red-500/10 rounded-2xl border border-red-500/20">
                      <div className="w-3 h-3 bg-red-600 rounded-full animate-ping" />
                      <span className="text-sm font-black text-red-600 uppercase tracking-widest">Pulse {formatTime(recordingTime)}</span>
                      <div className="flex-1" />
                      <button onClick={stopRecording} className="p-3 bg-red-600 text-white rounded-xl shadow-lg"><Square size={20} /></button>
                   </div>
                 ) : (
                   <input type="text" value={inputMessage} onChange={(e) => { setInputMessage(e.target.value); handleTyping(); }} placeholder={`Message ${activeChat || 'the hearth'}...`} className="flex-1 bg-[var(--amber-bg)] p-4 md:p-5 rounded-[1.5rem] text-sm md:text-lg border-none focus:outline-none placeholder:text-[var(--amber-text)] placeholder:opacity-20 font-bold text-[var(--amber-text)] transition-colors" />
                 )}

                 <div className="flex gap-2">
                    <button onClick={startRecording} disabled={isRecording || isUploading} className={`p-4 rounded-2xl transition-all ${isRecording ? 'bg-red-500 text-white scale-110 shadow-lg' : 'bg-[var(--amber-primary)]/10 text-[var(--amber-primary)] hover:bg-[var(--amber-primary)] hover:text-white'}`}><Mic size={26} /></button>
                    <button onClick={handleSendMessage} disabled={!inputMessage.trim() || isUploading} className="p-4.5 md:p-5 bg-[var(--amber-primary)] text-white rounded-[1.5rem] hover:bg-[var(--amber-accent)] shadow-glow-primary transition-all active:scale-90 disabled:opacity-20 disabled:shadow-none"><Send size={24} /></button>
                 </div>
              </div>
           </div>
        </div>
      </div>

      {/* Settings Modal */}
      <AnimatePresence>
         {isSettingsOpen && (
           <div className="fixed inset-0 bg-black/60 backdrop-blur-xl z-[100] flex items-center justify-center p-4">
              <motion.div initial={{ opacity:0, y: 50, scale:0.9 }} animate={{ opacity:1, y:0, scale:1 }} exit={{ opacity:0, y:50, scale:0.9 }} className="bg-[var(--chat-bg)] w-full max-w-lg rounded-[3rem] shadow-2xl border border-[var(--border-color)] overflow-hidden">
                 <div className="p-8 md:p-12">
                    <div className="flex justify-between items-center mb-10">
                       <h2 className="text-3xl font-black text-[var(--amber-primary)] uppercase tracking-tighter">Settings</h2>
                       <button onClick={() => setIsSettingsOpen(false)} className="p-3 hover:bg-[var(--amber-bg)] rounded-2xl transition-colors"><X size={28} /></button>
                    </div>

                    <div className="space-y-8">
                       <div className="flex items-center gap-6">
                          <div onClick={() => settingsPicInputRef.current?.click()} className="w-24 h-24 rounded-3xl bg-[var(--amber-bg)] border-2 border-[var(--border-color)] flex items-center justify-center cursor-pointer group relative overflow-hidden">
                             <input type="file" ref={settingsPicInputRef} className="hidden" accept="image/*" onChange={(e)=>{
                                const f = e.target.files?.[0]; if(f){const r=new FileReader(); r.onload=(ev)=>setAvatarUrl(ev.target?.result as string); r.readAsDataURL(f);}
                             }}/>
                             {avatarUrl ? <img src={avatarUrl} className="w-full h-full object-cover" /> : <UserIcon size={32} className="opacity-10" />}
                             <div className="absolute inset-0 bg-[var(--amber-primary)]/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white font-black text-[10px] uppercase">New Face</div>
                          </div>
                          <div className="flex-1">
                             <label className="text-[10px] font-black uppercase text-[var(--amber-text)] opacity-30 mb-2 block tracking-[0.2em]">Full Identity</label>
                             <input type="text" value={settingsName} onChange={(e)=>setSettingsName(e.target.value)} className="w-full bg-[var(--amber-bg)] p-4 rounded-2xl border border-[var(--border-color)] focus:outline-none focus:ring-2 focus:ring-[var(--amber-primary)] font-bold text-[var(--amber-text)] transition-colors" />
                          </div>
                       </div>

                       <div>
                          <label className="text-[10px] font-black uppercase text-[var(--amber-text)] opacity-30 mb-2 block tracking-[0.2em]">Personal Manifest (Bio)</label>
                          <textarea value={settingsBio} onChange={(e)=>setSettingsBio(e.target.value)} rows={3} placeholder="Tell us your story..." className="w-full bg-[var(--amber-bg)] p-4 rounded-2xl border border-[var(--border-color)] focus:outline-none focus:ring-2 focus:ring-[var(--amber-primary)] font-bold resize-none text-[var(--amber-text)] transition-colors" />
                       </div>

                       <div className="flex items-center justify-between p-6 bg-[var(--amber-primary)]/5 rounded-3xl border border-[var(--amber-primary)]/10">
                          <div className="flex items-center gap-4">
                             <div className="p-3 bg-[var(--amber-primary)]/20 text-[var(--amber-primary)] rounded-xl">{theme === 'dark' ? <Moon size={20} /> : <Sun size={20} />}</div>
                             <div>
                                <div className="text-sm font-black text-[var(--amber-text)]">Visual Mode</div>
                                <div className="text-[10px] font-bold text-[var(--amber-primary)] uppercase tracking-widest">{theme === 'dark' ? 'Midnight Amber' : 'Morning Glow'}</div>
                             </div>
                          </div>
                          <button onClick={()=>setTheme(theme === 'light' ? 'dark' : 'light')} className="relative w-14 h-8 bg-[var(--amber-primary)]/20 rounded-full transition-colors flex items-center p-1">
                             <motion.div animate={{ x: theme === 'light' ? 0 : 24 }} className="w-6 h-6 bg-[var(--amber-primary)] rounded-full shadow-lg" />
                          </button>
                       </div>
                    </div>

                    <div className="mt-12 flex gap-4">
                       <button onClick={()=>setIsSettingsOpen(false)} className="flex-1 py-5 bg-[var(--amber-bg)] text-[var(--amber-text)] opacity-40 font-black rounded-[1.5rem] hover:opacity-100 transition-all uppercase tracking-widest">Discard</button>
                       <button onClick={updateProfile} disabled={isUpdatingProfile} className="flex-2 py-5 bg-[var(--amber-primary)] text-white font-black rounded-[1.5rem] hover:bg-[var(--amber-accent)] shadow-glow-primary transition-all disabled:opacity-20 uppercase tracking-widest flex items-center justify-center gap-3 px-10">
                          {isUpdatingProfile ? <div className="w-5 h-5 border-4 border-white border-t-transparent rounded-full animate-spin" /> : <>Save Changes <Check size={20} /></>}
                       </button>
                    </div>
                 </div>
              </motion.div>
           </div>
         )}
      </AnimatePresence>

      <audio ref={remoteAudioRef} autoPlay />

      {/* Incoming Call Overlay */}
      <AnimatePresence>
        {callStatus === 'RINGING' && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-2xl z-[200] flex items-center justify-center p-6">
             <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-[var(--chat-bg)] p-12 rounded-[4rem] shadow-2xl max-w-sm w-full text-center border-[6px] border-[var(--amber-primary)]/10">
                <div className="w-32 h-32 bg-[var(--amber-primary)] text-white rounded-[3rem] flex items-center justify-center mx-auto mb-10 shadow-glow-primary animate-bounce"><PhoneIncoming size={56} /></div>
                <h2 className="text-4xl font-black text-[var(--amber-text)] mb-3 uppercase tracking-tighter italic">Incoming</h2>
                <p className="text-[var(--amber-primary)] font-black uppercase tracking-[0.3em] text-[10px] mb-12">{incomingCallFrom} is beaming you</p>
                <div className="grid grid-cols-2 gap-5">
                   <button onClick={() => { sendMessage(JSON.stringify({ action: 'webrtc_signal', caller_user: username, target_user: incomingCallFrom, webrtc_type: 'end_call' })); setCallStatus('IDLE'); }} className="py-5 bg-red-500/10 text-red-600 font-black rounded-3xl hover:bg-red-500 hover:text-white transition-all">IGNORE</button>
                   <button onClick={acceptCall} className="py-5 bg-green-500 text-white font-black rounded-3xl hover:bg-green-600 shadow-lg shadow-green-500/30 transition-all">HEAR</button>
                </div>
             </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  )
}

export default App
