import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../services/supabase';
import { generateSummary, generateFlashcards, generateQuiz, chatWithTutor } from '../services/openai';
import { extractTextFromFile } from '../services/fileParser';
import { transcribeRecording } from '../services/transcription';


const StudyGroup = () => {
  const [selectedAnswers, setSelectedAnswers] = useState({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [chatFile, setChatFile] = useState(null);
  const [chatFilePreview, setChatFilePreview] = useState(null);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordAction, setPasswordAction] = useState(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordError, setPasswordError] = useState('');

  const { groupId } = useParams();
  const navigate = useNavigate();
  const { userData } = useAuth();
  const [group, setGroup] = useState(null);
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [messageSending, setMessageSending] = useState(false);
  const [files, setFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [aiContent, setAiContent] = useState('');
  const [aiResult, setAiResult] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('chat');
  const [sessions, setSessions] = useState([]);
  const [sessionTitle, setSessionTitle] = useState('');
  const [sessionDescription, setSessionDescription] = useState('');
  const [sessionStartTime, setSessionStartTime] = useState('');
  const [sessionError, setSessionError] = useState('');
  const [sessionLoading, setSessionLoading] = useState(false);
  const liveTimeoutRef = useRef(null);
  const [tutorMessages, setTutorMessages] = useState([]);
  const [tutorInput, setTutorInput] = useState('');
  const [tutorLoading, setTutorLoading] = useState(false);
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const recordedChunksRef = useRef([]); // Ref to store chunks to avoid closure staleness
  const currentSessionRef = useRef(null); // Ref to store current session to avoid closure staleness
  // Live session recording state
  const [isRecording, setIsRecording] = useState(false);
  const [mediaRecorder, setMediaRecorder] = useState(null);
  const [currentSession, setCurrentSession] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [recordingUrls, setRecordingUrls] = useState({});
  const [summaryLoading, setSummaryLoading] = useState({});
  const [realtimeEnabled, setRealtimeEnabled] = useState(true);
  const pollingIntervalRef = useRef(null);

  // Join Live Modal State
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinName, setJoinName] = useState('');
  const [joinRoleNo, setJoinRoleNo] = useState('');
  const [joiningSession, setJoiningSession] = useState(null);

  // Attendance View State
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);
  const [attendanceList, setAttendanceList] = useState([]);
  const [loadingAttendance, setLoadingAttendance] = useState(false);
  const [viewingAttendanceSession, setViewingAttendanceSession] = useState(null);

  useEffect(() => {
    let cleanupMessages;
    let cleanupSessions;
    let cleanupFiles;

    if (userData) {
      fetchGroup();
      fetchFiles();
      cleanupMessages = subscribeMessages();
      cleanupSessions = subscribeSessions();
      cleanupFiles = subscribeFiles();
    }

    return () => {
      if (cleanupMessages) cleanupMessages();
      if (cleanupSessions) cleanupSessions();
      if (cleanupFiles) cleanupFiles();
      if (liveTimeoutRef.current) {
        clearTimeout(liveTimeoutRef.current);
        liveTimeoutRef.current = null;
      }
    };
  }, [groupId, userData]);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const fetchGroup = async () => {
    try {
      const { data: groupData, error } = await supabase
        .from('groups')
        .select('*')
        .eq('id', groupId)
        .single();

      if (error || !groupData) {
        navigate('/dashboard');
        return;
      }

      // Allow teachers to access their own groups
      const isGroupCreator = groupData.created_by === userData.id;

      // Check if user is a member (with retry for newly joined members)
      let membership = null;
      let membershipError = null;

      // Try checking membership up to 3 times with small delays (for newly joined members)
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data: membershipData, error: membershipErr } = await supabase
          .from('group_members')
          .select('*')
          .eq('group_id', groupId)
          .eq('user_id', userData.id)
          .maybeSingle();

        membership = membershipData;
        membershipError = membershipErr;

        if (membership || membershipError) break;

        // Wait a bit before retrying (only if not found and not creator)
        if (!isGroupCreator && attempt < 2) {
          await new Promise(resolve => setTimeout(resolve, 300));
        }
      }

      if (membershipError && !isGroupCreator) {
        console.error('Membership check error:', membershipError);
        navigate('/dashboard');
        return;
      }

      if (!membership && !isGroupCreator) {
        navigate('/dashboard');
        return;
      }

      // Count members
      const { data: members, error: membersError } = await supabase
        .from('group_members')
        .select('user_id')
        .eq('group_id', groupId);

      if (membersError) {
        console.error('Error loading member count:', membersError);
      }

      setGroup({
        ...groupData,
        membersCount: members ? members.length : 0,
      });
    } catch (error) {
      console.error('Error fetching group:', error);
      navigate('/dashboard');
    }
  };

  const handleOptionClick = (qIndex, optionIndex) => {
    if (quizSubmitted) return; // Don't allow changes after submission
    setSelectedAnswers(prev => ({
      ...prev,
      [qIndex]: optionIndex
    }));
  };

  const handleSubmitQuiz = () => {
    setQuizSubmitted(true);
  };

  const handleChatFileSelect = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setChatFile(file);

    // Create preview for images
    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (e) => setChatFilePreview(e.target.result);
      reader.readAsDataURL(file);
    } else {
      setChatFilePreview(null);
    }
  };

  const clearChatFile = () => {
    setChatFile(null);
    setChatFilePreview(null);
  };

  const verifyTeacherPassword = async (password) => {
    try {
      // Re-authenticate the user with their password
      const { error } = await supabase.auth.signInWithPassword({
        email: userData.email,
        password: password,
      });

      if (error) {
        setPasswordError('Invalid password');
        return false;
      }

      setPasswordError('');
      return true;
    } catch (error) {
      setPasswordError('Password verification failed');
      return false;
    }
  };

  const requirePasswordForTeacher = (action) => {
    if (userData?.role === 'teacher' || group?.created_by === userData?.id) {
      setPasswordAction(action);
      setShowPasswordModal(true);
      setPasswordInput('');
      setPasswordError('');
      return true;
    }
    return false;
  };

  const executePasswordAction = async () => {
    const isValid = await verifyTeacherPassword(passwordInput);
    if (isValid && passwordAction) {
      await passwordAction.callback();
      setShowPasswordModal(false);
      setPasswordAction(null);
      setPasswordInput('');
      setPasswordError('');
    }
  };

  const deleteGroup = async () => {
    // Only group creator or teachers can delete groups
    const canDelete = userData && (
      userData.role === 'teacher' ||
      group?.created_by === userData?.id
    );

    if (!canDelete) {
      alert('Only teachers or group creators can delete groups.');
      return;
    }

    // Require password verification
    requirePasswordForTeacher({
      type: 'deleteGroup',
      callback: () => performGroupDeletion()
    });
  };

  const performGroupDeletion = async () => {
    const confirmDelete = window.confirm(
      `Are you sure you want to delete the group "${group.name}"? This action cannot be undone and will remove all messages, files, and sessions.`
    );

    if (!confirmDelete) return;

    try {
      console.log('🗑️ Deleting group:', groupId);

      // Delete all associated data
      // 1. Delete all messages
      await supabase.from('messages').delete().eq('group_id', groupId);

      // 2. Delete all files
      const { data: files } = await supabase
        .from('files')
        .select('path')
        .eq('group_id', groupId);

      if (files && files.length > 0) {
        const filePaths = files.map(f => f.path).filter(Boolean);
        if (filePaths.length > 0) {
          await supabase.storage.from('group-files').remove(filePaths);
        }
      }
      await supabase.from('files').delete().eq('group_id', groupId);

      // 3. Delete all sessions
      const { data: sessions } = await supabase
        .from('sessions')
        .select('recording_path')
        .eq('group_id', groupId);

      if (sessions && sessions.length > 0) {
        const recordingPaths = sessions.map(s => s.recording_path).filter(Boolean);
        if (recordingPaths.length > 0) {
          await supabase.storage.from('session-recordings').remove(recordingPaths);
        }
      }
      await supabase.from('sessions').delete().eq('group_id', groupId);

      // 4. Delete all group members
      await supabase.from('group_members').delete().eq('group_id', groupId);

      // 5. Finally delete the group
      const { error } = await supabase.from('groups').delete().eq('id', groupId);

      if (error) throw error;

      console.log('✅ Group deleted successfully');
      alert('Group deleted successfully. Redirecting to dashboard...');

      // Navigate back to dashboard
      navigate('/dashboard');

    } catch (error) {
      console.error('❌ Delete group failed:', error);
      alert('Failed to delete group: ' + (error.message || 'Unknown error'));
    }
  };

  const deleteMessage = async (messageId) => {
    // Check if user can delete this message
    const message = messages.find(msg => msg.id === messageId);
    if (!message) return;

    const canDelete = userData && (
      userData.id === message.user_id || // Message sender
      userData.role === 'teacher' || // Any teacher
      group?.created_by === userData.id // Group creator
    );

    if (!canDelete) {
      alert('You can only delete your own messages or you must be a teacher/group creator.');
      return;
    }

    const confirmDelete = window.confirm('Are you sure you want to delete this message? This action cannot be undone.');
    if (!confirmDelete) return;

    try {
      console.log('🗑️ Deleting message:', messageId);
      console.log('📋 Message details:', message);

      // Step 1: Delete from database first
      const { data: deleteResult, error: dbError, count } = await supabase
        .from('messages')
        .delete()
        .eq('id', messageId)
        .select('id'); // Return the deleted message ID

      console.log('🗑️ Delete operation result:', { deleteResult, dbError, count });

      if (dbError) {
        console.error('❌ Database delete error:', dbError);
        throw dbError;
      }

      if (!count || count === 0) {
        console.error('❌ No rows were deleted - message may not exist or permission denied');
        throw new Error('Message was not deleted - it may not exist or you may not have permission to delete it');
      }

      console.log('✅ Message deleted from database. Rows affected:', count);

      // Step 2: Delete associated file from storage if exists
      if (message.file_url) {
        try {
          const urlParts = message.file_url.split('/');
          const fileName = urlParts[urlParts.length - 1];
          const filePath = `${groupId}/chat/${fileName}`;

          const { error: fileError } = await supabase.storage
            .from('chat-files')
            .remove([filePath]);

          if (fileError) {
            console.warn('⚠️ File delete error:', fileError);
          } else {
            console.log('✅ File deleted from storage');
          }
        } catch (fileError) {
          console.warn('⚠️ File delete exception:', fileError);
        }
      }

      // Step 3: Remove from UI immediately
      setMessages(prev => {
        const filtered = prev.filter(msg => msg.id !== messageId);
        console.log('🗑️ Removed from UI. Messages before:', prev.length, 'after:', filtered.length);
        return filtered;
      });

      // Step 4: Verify deletion after 1 second
      setTimeout(async () => {
        const { data: remainingMessages, error: verifyError } = await supabase
          .from('messages')
          .select('id')
          .eq('group_id', groupId);

        if (!verifyError && remainingMessages) {
          const messageStillExists = remainingMessages.some(msg => msg.id === messageId);
          console.log('🔍 Verification - Message still exists:', messageStillExists);

          if (!messageStillExists) {
            console.log('✅ Confirmed: Message permanently deleted');
            // Final UI sync to ensure consistency
            setMessages(prev => prev.filter(msg => msg.id !== messageId));
          }
        }
      }, 1000);

    } catch (error) {
      console.error('❌ Delete failed:', error);
      alert('Failed to delete message: ' + (error.message || 'Unknown error'));
    }
  };


  const subscribeMessages = () => {
    console.log('Setting up message subscription for group:', groupId);

    const loadInitial = async () => {
      console.log('Loading initial messages...');
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('group_id', groupId)
        .order('created_at', { ascending: true });

      if (!error && data) {
        console.log('Loaded initial messages:', data.length);
        // Always use database data as authoritative source
        setMessages(data);
      } else if (error) {
        console.error('Error loading initial messages:', error);
      }
    };

    loadInitial();

    // Start fallback polling
    const startPolling = () => {
      if (pollingIntervalRef.current) {
        clearInterval(pollingIntervalRef.current);
      }

      pollingIntervalRef.current = setInterval(async () => {
        console.log('Polling for new messages...');
        const { data, error } = await supabase
          .from('messages')
          .select('*')
          .eq('group_id', groupId)
          .order('created_at', { ascending: true });

        if (!error && data) {
          console.log('Polling received messages from database:', data.length);
          setMessages(prev => {
            console.log('Current local messages:', prev.length);

            // Always sync with database data to ensure consistency
            const currentMessageIds = prev.map(msg => msg.id);
            const databaseMessageIds = data.map(msg => msg.id);

            // Find deleted messages (in prev but not in data)
            const deletedIds = currentMessageIds.filter(id => !databaseMessageIds.includes(id));

            // Find new messages (in data but not in prev)
            const newMessages = data.filter(dbMsg => !currentMessageIds.includes(dbMsg.id));

            if (deletedIds.length > 0) {
              console.log('Polling detected deleted messages:', deletedIds);
            }
            if (newMessages.length > 0) {
              console.log('Polling detected new messages:', newMessages.length);
            }

            // Return the authoritative database data
            console.log('Syncing with database data');
            return data;
          });
        }
      }, 3000); // Poll every 3 seconds
    };

    const channel = supabase
      .channel(`messages:group:${groupId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `group_id=eq.${groupId}`
        },
        (payload) => {
          console.log('Received new message via real-time:', payload.new);
          setRealtimeEnabled(true);
          // Stop polling when real-time works
          if (pollingIntervalRef.current) {
            clearInterval(pollingIntervalRef.current);
            pollingIntervalRef.current = null;
          }

          setMessages((prev) => {
            // Avoid duplicates if we already added it manually
            if (prev.some(msg => msg.id === payload.new.id)) {
              console.log('Message already exists, skipping');
              return prev;
            }
            console.log('Adding new message to state');
            return [...prev, payload.new];
          });
          scrollToBottom();
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'messages',
          filter: `group_id=eq.${groupId}`
        },
        (payload) => {
          console.log('Received message deletion via real-time:', payload.old);
          setRealtimeEnabled(true);
          // Stop polling when real-time works
          if (pollingIntervalRef.current) {
            clearInterval(pollingIntervalRef.current);
            pollingIntervalRef.current = null;
          }

          setMessages((prev) => {
            console.log('Removing deleted message from state');
            return prev.filter(msg => msg.id !== payload.old.id);
          });
        },
      )
      .subscribe((status) => {
        console.log('Subscription status:', status);
        if (status === 'SUBSCRIBED') {
          console.log('Successfully subscribed to messages channel for group:', groupId);
          setRealtimeEnabled(true);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.error('Real-time subscription failed, falling back to polling');
          setRealtimeEnabled(false);
          startPolling();
        }
      });

    // Start polling as fallback after 5 seconds if real-time doesn't connect
    setTimeout(() => {
      if (realtimeEnabled) {
        console.log('Real-time might not be working, starting fallback polling');
        setRealtimeEnabled(false);
        startPolling();
      }
    }, 5000);

    return () => {
      console.log('Cleaning up message subscription');
      supabase.removeChannel(channel);
      if (pollingIntervalRef.current) {
        clearInterval(pollingIntervalRef.current);
        pollingIntervalRef.current = null;
      }
    };
  };

  const subscribeFiles = () => {
    const channel = supabase
      .channel(`files_${groupId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'files', filter: `group_id=eq.${groupId}` },
        (_PAYLOAD) => {
          fetchFiles();
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'files', filter: `group_id=eq.${groupId}` },
        (payload) => {
          setFiles((prev) => prev.filter((f) => f.id !== payload.old.id));
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'files', filter: `group_id=eq.${groupId}` },
        (_PAYLOAD) => {
          fetchFiles();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  };

  const fetchFiles = async () => {
    try {
      const { data, error } = await supabase
        .from('files')
        .select('*')
        .eq('group_id', groupId)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Database error fetching files:', error);
        return;
      }

      const mapped = await Promise.all(
        (data || []).map(async (file) => {
          try {
            const { data: publicUrlData } = supabase.storage
              .from('group-files')
              .getPublicUrl(file.path);

            let url = publicUrlData?.publicUrl || '';

            // Always try to create a signed URL to ensure access regardless of bucket policy
            try {
              const { data: signedData } = await supabase.storage
                .from('group-files')
                .createSignedUrl(file.path, 3600);
              url = signedData?.signedUrl || url;
            } catch (signedErr) {
              console.error('Signed URL generation failed for:', file.name, signedErr);
            }

            return {
              id: file.id,
              name: file.name,
              url,
              path: file.path,
              uploadedBy: file.uploaded_by,
              uploadedByName: file.uploaded_by_name,
              uploadedAt: file.created_at,
            };
          } catch (urlError) {
            console.error('Error getting URL for file:', file.name, urlError);
            return {
              id: file.id,
              name: file.name,
              url: '',
              path: file.path,
              uploadedBy: file.uploaded_by,
              uploadedByName: file.uploaded_by_name,
              uploadedAt: file.created_at,
            };
          }
        }),
      );

      setFiles(mapped);
    } catch (error) {
      console.error('Error fetching files:', error);
      // Show user-friendly error message
      alert('Failed to load files: ' + (error.message || 'Unknown error'));
    }
  };

  const subscribeSessions = () => {
    const loadInitial = async () => {
      const { data, error } = await supabase
        .from('sessions')
        .select('*')
        .eq('group_id', groupId)
        .order('start_time', { ascending: true });

      if (!error && data) {
        console.log('Loaded initial sessions:', data);
        setSessions(data);

        // Load recording URLs for sessions that have recordings
        data.forEach(session => {
          if (session.recording_path) {
            loadRecordingUrl(session);
          }
        });
      }
    };
    loadInitial();

    const channel = supabase
      .channel(`sessions:group:${groupId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'sessions', filter: `group_id=eq.${groupId}` },
        (payload) => {
          console.log('Received INSERT event for session:', payload.new);
          setSessions((prev) => {
            if (prev.some(session => session.id === payload.new.id)) return prev;
            return [...prev, payload.new];
          });

          // Load recording URL for new session if it has a recording
          if (payload.new.recording_path) {
            loadRecordingUrl(payload.new);
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'sessions', filter: `group_id=eq.${groupId}` },
        (payload) => {
          console.log('Received UPDATE event for session:', payload.new);
          setSessions((prev) => {
            return prev.map(session =>
              session.id === payload.new.id ? { ...session, ...payload.new } : session
            );
          });

          // Also update recordingUrls if recording_path is present
          if (payload.new.recording_path) {
            loadRecordingUrl(payload.new);
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'sessions', filter: `group_id=eq.${groupId}` },
        (payload) => {
          console.log('Received DELETE event for session:', payload.old);
          setSessions((prev) => prev.filter(s => s.id !== payload.old.id));
          // Remove any cached recording URL for the deleted session
          setRecordingUrls(prev => {
            const next = { ...prev };
            if (next[payload.old.id]) delete next[payload.old.id];
            return next;
          });
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  };

  // Helper to refresh sessions from DB and update recording URLs
  const fetchSessions = async () => {
    try {
      const { data, error } = await supabase
        .from('sessions')
        .select('*')
        .eq('group_id', groupId)
        .order('start_time', { ascending: true });

      if (error) {
        console.error('Error fetching sessions:', error);
        return;
      }

      if (data) {
        setSessions(data);
        data.forEach(s => {
          if (s.recording_path) loadRecordingUrl(s);
        });
      }
    } catch (err) {
      console.error('fetchSessions error:', err);
    }
  };
  const sendMessage = async (e) => {
    e.preventDefault();
    if (!newMessage.trim() && !chatFile) return;
    if (messageSending) return;

    const messageText = newMessage.trim();
    const tempId = `temp-${Date.now()}`;

    // Create optimistic message for immediate UI update
    const optimisticMessage = {
      id: tempId,
      group_id: groupId,
      user_id: userData.id,
      user_name: userData.name,
      text: messageText,
      file_url: chatFilePreview || null,
      file_name: chatFile ? chatFile.name : null,
      file_type: chatFile ? chatFile.type : null,
      created_at: new Date().toISOString(),
    };

    // Immediately add message to UI for instant feedback
    setMessages(prev => [...prev, optimisticMessage]);
    setNewMessage('');
    scrollToBottom();

    let fileUrl = null;
    let fileName = null;
    let fileType = null;

    // Upload file if present
    if (chatFile) {
      try {
        const path = `${groupId}/chat/${Date.now()}-${chatFile.name}`;
        const { error: uploadError } = await supabase.storage
          .from('chat-files')
          .upload(path, chatFile);

        if (uploadError) throw uploadError;

        const { data: publicUrlData } = supabase.storage
          .from('chat-files')
          .getPublicUrl(path);

        fileUrl = publicUrlData?.publicUrl || '';
        fileName = chatFile.name;
        fileType = chatFile.type;
      } catch (error) {
        console.error('Error uploading chat file:', error);
        alert('Failed to upload file: ' + error.message);
        setMessageSending(false);
        return;
      }
    }

    try {
      setMessageSending(true);
      const { data, error } = await supabase.from('messages').insert({
        group_id: groupId,
        user_id: userData.id,
        user_name: userData.name,
        text: messageText,
        file_url: fileUrl,
        file_name: fileName,
        file_type: fileType,
      }).select().single();

      if (error) throw error;

      // Replace optimistic message with real one
      if (data) {
        setMessages(prev => prev.map(msg =>
          msg.id === tempId ? data : msg
        ));
      }
    } catch (error) {
      console.error('Error sending message:', error);
      // Remove optimistic message if it failed
      setMessages(prev => prev.filter(msg => msg.id !== tempId));
      // Restore the message text so user can retry
      setNewMessage(messageText);
    } finally {
      setMessageSending(false);
      clearChatFile();
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    // Get current user directly from Supabase for better reliability
    const { data: { user }, error: userError } = await supabase.auth.getUser();

    if (userError || !user) {
      console.error('User not logged in:', userError?.message || 'No user found');
      return;
    }

    setUploading(true);
    try {
      const path = `${groupId}/${Date.now()}-${file.name}`;
      const { error: uploadError } = await supabase.storage
        .from('group-files')
        .upload(path, file);

      if (uploadError) throw uploadError;

      const { error: dbError } = await supabase.from('files').insert({
        group_id: groupId,
        name: file.name,
        path,
        uploaded_by: user.id,
        uploaded_by_name: user.user_metadata?.name || user.email || 'Unknown User',
      });

      if (dbError) throw dbError;

      await fetchFiles();
    } catch (error) {
      console.error('Error uploading file:', error);
      // Show user-friendly error message
      alert('Failed to upload file: ' + (error.message || 'Unknown error'));
    } finally {
      setUploading(false);
    }
  };

  // const deleteFile = async (file) => {
  //   const isTeacherLocal = group?.created_by === userData?.id;
  //   if (!userData || (userData.id !== file.uploadedBy && !isTeacherLocal)) {
  //     alert('Only the teacher or uploader can delete this file.');
  //     return;
  //   }

  //   const confirmDelete = window.confirm(`Delete file "${file.name}"? This action cannot be undone.`);
  //   if (!confirmDelete) return;

  //   try {
  //     const filePath = file.path || file.path?.toString();
  //     if (!filePath) {
  //       throw new Error('File path unavailable. Cannot delete file from storage.');
  //     }

  //     const { error: storageError } = await supabase.storage.from('group-files').remove([filePath]);
  //     if (storageError) throw storageError;

  //     const { error } = await supabase.from('files').delete().eq('id', file.id);
  //     if (error) throw error;

  //     setFiles((prev) => prev.filter((f) => f.id !== file.id));
  //     await fetchFiles();
  //   } catch (err) {
  //     console.error('DELETE FAILED:', err);
  //     alert(err.message || 'Delete failed');
  //   }
  // };



  // Removed unused file-selection helpers to reduce bundle size and complexity.

  const handleAISummary = async () => {
    if (!aiContent.trim()) {
      alert('Please select a file first or enter content');
      return;
    }

    setAiLoading(true);
    setAiResult(null);
    try {
      const usedFileName = selectedFile?.name || null;
      const summary = await generateSummary(aiContent);
      setAiResult({ type: 'summary', content: summary, fileName: usedFileName });
    } catch (error) {
      alert('Error generating summary: ' + error.message);
    } finally {
      setAiLoading(false);
    }
  };



  const fetchFileContent = async (file) => {
    if (!file || !file.url) {
      alert('No file URL available');
      return;
    }

    try {
      setAiLoading(true);

      // Check if we're in demo mode by testing a simple fetch to detect missing Supabase
      // This prevents any actual fetch attempts that would fail
      if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY) {
        alert('Demo mode: File content loading requires Supabase configuration. Please enter text manually in the AI content area to use AI features.');
        return;
      }

      // If we have real Supabase config, proceed with fetch
      const res = await fetch(file.url);
      if (!res.ok) throw new Error('Failed to fetch file content');

      const blob = await res.blob();
      const text = await extractTextFromFile(blob);

      if (text && text.length > 0) {
        setAiContent(text.slice(0, 200000));
        setSelectedFile({ name: file.name, url: file.url, source: 'uploaded' });
      } else {
        const fallback = await res.text();
        if (fallback && fallback.length > 0) {
          setAiContent(fallback.slice(0, 200000));
          setSelectedFile({ name: file.name, url: file.url, source: 'uploaded' });
        } else alert('Could not extract text from this file. Try a text version.');
      }
    } catch (err) {
      console.error('fetchFileContent error', err);
      alert('Failed to load file content: ' + (err.message || 'Unknown') + '. Please enter text manually in the AI content area.');
    } finally {
      setAiLoading(false);
    }
  };

  // Jitsi helpers
  const getRoomName = (session) => {
    return `study-group-${groupId}-${session?.id || Date.now()}`;
  };

  const getJitsiPublicUrl = (session) => {
    const meetingId = session.id || session.meeting_id || 'meeting-' + Date.now();
    return `https://meet.jit.si/${meetingId}`;
  };
  


  const handleAIFlashcards = async () => {
    if (!aiContent.trim()) {
      alert('Please select a file first or enter content');
      return;
    }

    setAiLoading(true);
    setAiResult(null);
    try {
      const usedFileName = selectedFile?.name || null;
      const flashcards = await generateFlashcards(aiContent);
      setAiResult({ type: 'flashcards', content: flashcards, fileName: usedFileName });
    } catch (error) {
      alert('Error generating flashcards: ' + error.message);
    } finally {
      setAiLoading(false);
    }
  };

  const handleAIQuiz = async () => {
    if (!aiContent.trim()) {
      alert('Please select a file first or enter content');
      return;
    }

    setAiLoading(true);
    setAiResult(null);
    try {
      const usedFileName = selectedFile?.name || null;
      const quiz = await generateQuiz(aiContent);
      setAiResult({ type: 'quiz', content: quiz, fileName: usedFileName });
    } catch (error) {
      alert('Error generating quiz: ' + error.message);
    } finally {
      setAiLoading(false);
    }
  };

  const handleResetQuiz = async () => {
    setQuizSubmitted(false);
    setSelectedAnswers({});
    setAiLoading(true);
    setAiResult(null);
    
    try {
      const usedFileName = selectedFile?.name || null;
      const quiz = await generateQuiz(aiContent);
      setAiResult({ type: 'quiz', content: quiz, fileName: usedFileName });
    } catch (error) {
      alert('Error regenerating quiz: ' + error.message);
    } finally {
      setAiLoading(false);
    }
  };

  const createSession = async (e) => {
    e.preventDefault();
    setSessionError('');

    // Require title, description, and start time/date
    if (!sessionTitle.trim()) {
      setSessionError('Please provide a session title.');
      return;
    }

    if (!sessionDescription.trim()) {
      setSessionError('Please provide a session description.');
      return;
    }

    if (!sessionStartTime) {
      setSessionError('Please provide a start date and time.');
      return;
    }

    // Validate start time format and ensure it's in the future
    const start = new Date(sessionStartTime);
    if (Number.isNaN(start.getTime())) {
      setSessionError('Invalid start time format.');
      return;
    }
    const now = new Date();
    if (start.getTime() <= now.getTime()) {
      setSessionError('Start time must be in the future. Please choose a future date/time.');
      return;
    }
    setSessionLoading(true);
    try {
      if (!userData) {
        setSessionError('You must be logged in to create a session.');
        setSessionLoading(false);
        return;
      }

      const createdById = userData.id;
      const createdByName = userData.name || userData.email || 'Unknown User';

      const { data, error } = await supabase.from('sessions').insert({
        group_id: groupId,
        title: sessionTitle,
        description: sessionDescription,
        start_time: sessionStartTime ? new Date(sessionStartTime).toISOString() : null,
        created_by: createdById,
        created_by_name: createdByName,
      }).select().single();

      if (error) throw error;

      // Optimistically update state
      if (data) {
        setSessions(prev => {
          if (prev.some(session => session.id === data.id)) return prev;
          return [...prev, data];
        });
      }
      setSessionTitle('');
      setSessionDescription('');
      setSessionStartTime('');
      setSessionLoading(false);

      // Trigger email notification (fire and forget)
      supabase.functions.invoke('notify-group-session', {
        body: {
          topic: sessionTitle,
          startTime: sessionStartTime,
          groupId: groupId,
          groupName: group.name
        }
      }).then(({ data, error }) => {
        if (error) {
          console.error('Failed to send notifications:', error);
          alert('Session created, but failed to send email notifications. Check console for details.');
        } else {
          console.log('Notification result:', data);
          alert('Session scheduled and ' + (data?.count || 0) + ' email notifications sent!');
        }
      });
    } catch (error) {
      console.error('Error creating session:', error);
      // Attempt to surface useful error information for debugging/RLS failures
      const details = [];
      if (error?.message) details.push(error.message);
      if (error?.details) details.push(error.details);
      if (error?.hint) details.push(error.hint);
      if (error?.code) details.push(`code: ${error.code}`);
      const message = details.length ? details.join(' — ') : (typeof error === 'string' ? error : JSON.stringify(error));
      setSessionError('Failed to create session: ' + message);
      setSessionLoading(false);
    }
  };

  const startRecording = async (session) => {
    // Check browser support
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      alert('Your browser does not support audio recording. Please use a modern browser like Chrome, Firefox, or Edge.');
      return;
    }

    try {
      // Set the current session
      setCurrentSession(session);
      currentSessionRef.current = session;
      recordedChunksRef.current = []; // Clear previous recordings

      // Request microphone permissions
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      // Create media recorder with specific time slice for more frequent data availability
      const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm; codecs=opus' });
      setMediaRecorder(recorder);

      // Set up event listeners
      recorder.ondataavailable = (event) => {
        console.log('Data available event:', event.data.size, 'bytes');
        if (event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };

      // Log errors
      recorder.onerror = (event) => {
        console.error('MediaRecorder error:', event.error);
        alert('Recording error occurred: ' + event.error.message);
      };

      recorder.onstop = async () => {
        // Process the recorded audio
        await processRecording();
      };

      // Start recording with 1 second time slices to ensure data is available
      recorder.start(1000);
      setIsRecording(true);

      console.log('Recording started');
    } catch (error) {
      console.error('Error starting recording:', error);
      alert('Failed to start recording: ' + error.message);
    }
  };

  const stopRecording = () => {
    if (mediaRecorder && isRecording) {
      try {
        mediaRecorder.stop();
        setIsRecording(false);

        // Stop all tracks
        mediaRecorder.stream.getTracks().forEach(track => track.stop());

        console.log('Recording stopped');
      } catch (error) {
        console.error('Error stopping recording:', error);
        alert('Error stopping recording: ' + error.message);
      }
    }
  };
  const processRecording = async () => {
    const chunks = recordedChunksRef.current;
    console.log('Starting processRecording with', chunks.length, 'chunks');

    if (chunks.length === 0) {
      console.warn('No recorded chunks available');
      alert('No audio data was recorded. Please try again.');
      setIsProcessing(false);
      return;
    }

    setIsProcessing(true);

    try {
      // Create blob from recorded chunks
      const audioBlob = new Blob(chunks, { type: 'audio/webm' });
      console.log('Created audio blob of size:', audioBlob.size, 'bytes');

      // Upload to Supabase storage under a folder for this group
      const session = currentSessionRef.current;
      if (!session) {
        throw new Error('No active session found for recording processing');
      }

      const baseName = `${session.id}-${Date.now()}.webm`;
      const storagePath = `${groupId}/${baseName}`;
      // Use a File object for better compatibility
      const fileForUpload = new File([audioBlob], baseName, { type: audioBlob.type || 'audio/webm' });

      console.log('Uploading file to storage path:', storagePath);
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from('session-recordings')
        .upload(storagePath, fileForUpload, { contentType: audioBlob.type || 'audio/webm', upsert: true });

      if (uploadError) {
        console.error('Upload error:', uploadError);
        throw new Error('Failed to upload recording: ' + (uploadError.message || JSON.stringify(uploadError)));
      }
      console.log('Upload successful:', uploadData);
      const path = uploadData?.path || storagePath;

      // Verify listing (optional) using the group folder
      try {
        const { data: listCheck, error: listError } = await supabase.storage
          .from('session-recordings')
          .list(groupId, { search: baseName, limit: 1 });
        if (listError) console.error('List verification error:', listError);
        else console.log('List verification result:', listCheck);
      } catch (e) {
        console.error('List verification failed:', e);
      }

      const { data: pathUpdated, error: pathUpdateError } = await supabase
        .from('sessions')
        .update({
          recording_path: path,
          recording_uploaded_at: new Date().toISOString(),
        })
        .eq('id', session.id)
        .select();
      if (pathUpdateError) {
        console.error('Database update error (recording_path):', pathUpdateError);
        throw new Error('Failed to update session with recording path: ' + pathUpdateError.message);
      }
      setSessions(prev => prev.map(s => (s.id === session.id ? (pathUpdated?.[0] || {
        ...s,
        recording_path: path,
        recording_uploaded_at: new Date().toISOString(),
      }) : s)));

      // Get signed URL for the uploaded file
      console.log('Creating signed URL for:', path);
      const { data: { signedUrl }, error: signedUrlError } = await supabase.storage
        .from('session-recordings')
        .createSignedUrl(path, 3600); // 1 hour expiry

      if (signedUrlError) {
        console.error('Signed URL error:', signedUrlError);
        throw new Error('Failed to create signed URL: ' + signedUrlError.message);
      }
      console.log('Signed URL created:', signedUrl);
      // Make the recording immediately available in the UI for this client
      try {
        setRecordingUrls(prev => ({ ...prev, [session.id]: signedUrl }));
      } catch (e) {
        console.error('Failed to set recording URL in state:', e);
      }

      // Transcribe the audio using AssemblyAI
      console.log('Starting transcription...');
      const transcription = await transcribeRecording(audioBlob, signedUrl);
      console.log('Transcription result:', transcription);

      if (transcription) {
        // Generate summary
        let summary = '';
        try {
          summary = await generateSummary(transcription);
        } catch (summaryError) {
          console.error('Error generating summary:', summaryError);
          // Continue even if summary fails - we still have the transcript
          summary = 'Summary could not be generated.';
        }

        // Update session with transcript and summary
        console.log('Updating session with transcript and summary');
        const { data: updated, error: updateError } = await supabase
          .from('sessions')
          .update({
            transcript: transcription,
            ai_summary: summary,
            recording_path: path,
            recording_uploaded_at: new Date().toISOString()
          })
          .eq('id', session.id)
          .select();

        if (updateError) {
          console.error('Database update error:', updateError);
          throw new Error('Failed to update session: ' + updateError.message);
        }
        console.log('Session updated successfully');

        // Update local state with transcript and summary immediately
        setSessions(prev => prev.map(s => {
          if (s.id === session.id) {
            const updatedSession = updated?.[0] || {
              ...s,
              transcript: transcription,
              ai_summary: summary,
              recording_path: path,
              recording_uploaded_at: new Date().toISOString()
            };
            console.log('Updating session with transcript and summary in UI:', updatedSession);
            return updatedSession;
          }
          return s;
        }));

        // Refresh sessions from DB to ensure we show the latest ai_summary
        try {
          await fetchSessions();
        } catch (e) {
          console.error('Failed to refresh sessions after update:', e);
        }

        // Show success message with summary preview
        const summaryPreview = summary && summary !== 'Summary could not be generated.'
          ? `\n\nSummary Preview:\n${summary.substring(0, 200)}${summary.length > 200 ? '...' : ''}`
          : '';

        alert('Session recorded successfully! Audio uploaded and processed.' +
          (summary && summary !== 'Summary could not be generated.' ? ' AI Summary generated.' : ' Transcript saved.'));
      } else {
        throw new Error('Transcription failed - no text returned');
      }
    } catch (error) {
      console.error('Error processing recording:', error);
      alert('Failed to process recording: ' + error.message);
    } finally {
      // Reset recording state
      setIsProcessing(false);
      setCurrentSession(null);
    }
  };

  const loadRecordingUrl = async (session) => {
    try {
      if (!session?.recording_path) return;
      const { data: { signedUrl }, error } = await supabase.storage
        .from('session-recordings')
        .createSignedUrl(session.recording_path, 3600);
      if (error) throw error;
      setRecordingUrls(prev => ({ ...prev, [session.id]: signedUrl }));
    } catch (err) {
      console.error('Failed to load recording URL:', err);
      // Don't show alert to user for this background operation, just log it
    }
  };
  const generateSummaryFromRecording = async (session) => {
    try {
      if (!session?.recording_path) {
        alert('No recording found for this session.');
        return;
      }
      setSummaryLoading(prev => ({ ...prev, [session.id]: true }));
      const { data: { signedUrl }, error } = await supabase.storage
        .from('session-recordings')
        .createSignedUrl(session.recording_path, 3600);
      if (error) throw error;
      // Ensure the signed URL is stored so the audio control can use it
      setRecordingUrls(prev => ({ ...prev, [session.id]: signedUrl }));
      const transcription = await transcribeRecording(undefined, signedUrl);
      let summary = '';
      try {
        summary = await generateSummary(transcription || '');
      } catch {
        summary = 'Summary could not be generated.';
      }
      const { data: updated, error: updateError } = await supabase
        .from('sessions')
        .update({
          transcript: transcription || session.transcript || '',
          ai_summary: summary,
          recording_path: session.recording_path,
        })
        .eq('id', session.id)
        .select();
      if (updateError) throw updateError;
      // Update local state with the generated summary
      setSessions(prev => prev.map(s => {
        if (s.id === session.id) {
          // Ensure all relevant fields are updated
          const updatedSession = updated?.[0] || {
            ...s,
            transcript: transcription || s.transcript || '',
            ai_summary: summary,
            recording_path: session.recording_path,
          };
          console.log('Updating session with summary in UI:', updatedSession);
          // Also update recordingUrls so the audio player can load the recording
          if (session.recording_path) {
            loadRecordingUrl(updatedSession);
          }
          return updatedSession;
        }
        return s;
      })); alert('AI summary generated from recording.');
    } catch (err) {
      alert('Failed to generate summary: ' + (err.message || 'Unknown error'));
    } finally {
      setSummaryLoading(prev => ({ ...prev, [session.id]: false }));
    }
  };

  const deleteLiveMeeting = async (session) => {
    console.log('Delete session called for:', session);

    // Only the creator can delete the session
    // Allow deletion by the session creator, the group owner, or users with role 'teacher'
    const canDelete = userData && (
      userData.id === session.created_by ||
      group?.created_by === userData.id ||
      userData.role === 'teacher'
    );

    if (!canDelete) {
      console.log('Permission denied:', userData?.id, 'vs', session.created_by);
      alert('Only the session creator, group owner, or a teacher can delete this session.');
      return;
    }

    // Check if user is a teacher and requires password verification
    const isTeacher = userData?.role === 'teacher' || group?.created_by === userData?.id;

    if (isTeacher) {
      // Require password verification for teachers
      requirePasswordForTeacher({
        type: 'deleteSession',
        callback: () => performSessionDeletion(session)
      });
    } else {
      // Non-teachers can delete directly (if they have permission)
      performSessionDeletion(session);
    }
  };

  const performSessionDeletion = async (session) => {
    const confirmDelete = window.confirm(
      `Delete session "${session.title}"? This action cannot be undone.`
    );

    if (!confirmDelete) {
      console.log('Delete cancelled by user');
      return;
    }

    try {
      console.log('Starting delete process for session:', session.id);

      // Delete the audio file from storage if it exists
      if (session.recording_path) {
        console.log('Deleting audio file:', session.recording_path);
        const { error: storageError } = await supabase
          .storage
          .from('session-recordings')
          .remove([session.recording_path]);

        if (storageError) {
          console.error('Error deleting audio file:', storageError);
          // Don't throw here - we still want to delete the session even if audio deletion fails
        }
      }


      // Delete the session from the database (also select returned rows for debug)
      console.log('Deleting session from database:', session.id);
      const { data: deletedData, error } = await supabase
        .from('sessions')
        .delete()
        .eq('id', session.id)
        .select();

      if (error) {
        console.error('Database delete error:', error);
        alert('Failed to delete session: ' + (error.message || JSON.stringify(error)));
        throw error;
      }

      console.log('Session deleted successfully from database, returned:', deletedData);

      // Update UI (remove deleted session from state)
      console.log('Updating UI state');
      setSessions(prev => {
        const newSessions = prev.filter(s => s.id !== session.id);
        console.log('Sessions before:', prev.length, 'after:', newSessions.length);
        return newSessions;
      });

      // Clear any cached recording URL for the deleted session
      setRecordingUrls(prev => {
        const next = { ...prev };
        if (next[session.id]) {
          delete next[session.id];
          console.log('Cleared recording URL cache for deleted session:', session.id);
        }
        return next;
      });

      // Fallback: refresh sessions from DB to ensure UI consistency
      try {
        await fetchSessions();
      } catch (refreshErr) {
        console.warn('Failed to refresh sessions after delete:', refreshErr);
      }

      // Show success message
      alert('Session deleted successfully!');

    } catch (err) {
      console.error('Error deleting session:', err);
      alert('Failed to delete session: ' + (err.message || 'Unknown error'));
    }
  };


  const sendTutorMessage = async (e) => {
    e.preventDefault();
    if (tutorLoading) return;
    if (!tutorInput.trim()) return;

    const newUserMessage = { role: 'user', content: tutorInput };
    setTutorMessages((prev) => [...prev, newUserMessage]);
    setTutorInput('');
    setTutorLoading(true);

    try {
      // Construct rich context
      const recentChat = messages.slice(-15).map(m => `${m.user_name}: ${m.text}`).join('\n');
      const fileList = files.map(f => f.name).join(', ');
      // Truncate aiContent to ~20k chars to avoid token limits while providing context
      const fileContext = aiContent ? `\n\nSelected content from file (${selectedFile?.name}):\n${aiContent.slice(0, 20000)}...` : '';

      const contextContent = `
Current Study Group: ${group.name}
Teacher: ${group.created_by_name}

Available Files: ${fileList || 'None'}

Recent Group Chat Messages:
${recentChat || 'No recent messages'}
${fileContext}

Instructions:
Use the provided context (chat history, files, etc.) to help the user. You can answer general questions or questions specific to the group data above.
`;

      const aiMessage = await chatWithTutor([
        ...tutorMessages,
        newUserMessage,
        {
          role: 'user',
          content: contextContent,
        },
      ]);
      setTutorMessages((prev) => [...prev, aiMessage]);
    } catch (error) {
      console.error('Error in tutor chat:', error);
      alert(error.message || 'Failed to get a response from the AI tutor.');
    } finally {
      setTutorLoading(false);
    }
  };


  const handleJoinClick = (session) => {
    // If teacher, can join directly (or we can insist on flow)
    // The requirement says "when student join the meeting then it ask a pop of".
    // So for teachers, we allow them to join directly.
    if (userData?.role === 'teacher' || group?.created_by === userData?.id) {
      openJitsi(session);
    } else {
      setJoiningSession(session);
      setJoinName(userData?.name || '');
      setShowJoinModal(true);
    }
  };

  const openJitsi = (session) => {
    const jitsiWindow = window.open(
      getJitsiPublicUrl(session),
      '_blank',
      'width=1200,height=800,scrollbars=yes,resizable=yes'
    );
    if (jitsiWindow) {
      jitsiWindow.focus();
    } else {
      alert('Please allow popups for this site to join the meeting.');
    }
  };

  const submitJoinDetails = async (e) => {
    e.preventDefault();
    if (!joinName.trim() || !joinRoleNo.trim()) {
      alert('Please enter both Name and Role Number.');
      return;
    }

    try {
      // Record attendance
      const { error } = await supabase.from('session_attendance').insert({
        session_id: joiningSession.id,
        user_id: userData?.id,
        student_name: joinName,
        role_number: joinRoleNo,
      });

      if (error) {
        console.error('Attendance insert error:', error);
        alert('Failed to record attendance: ' + error.message);
        return;
      }

      openJitsi(joiningSession);
      setShowJoinModal(false);
      setJoinName('');
      setJoinRoleNo('');
      setJoiningSession(null);
    } catch (error) {
      console.error('Join error:', error);
      alert('An error occurred. Please try again.');
    }
  };

  const viewAttendance = async (session) => {
    setViewingAttendanceSession(session);
    setShowAttendanceModal(true);
    setLoadingAttendance(true);
    setAttendanceList([]);

    try {
      const { data, error } = await supabase
        .from('session_attendance')
        .select('*')
        .eq('session_id', session.id)
        .order('joined_at', { ascending: false });

      if (error) throw error;
      setAttendanceList(data || []);
    } catch (error) {
      console.error('Fetch attendance error:', error);
      alert('Failed to load attendance records.');
    } finally {
      setLoadingAttendance(false);
    }
  };

  if (!group) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  const isTeacher = group.created_by === userData?.id;

  return (
    <div className="bg-slate-950 text-slate-50">
      <div className="border-b border-slate-800/80 px-4 sm:px-8 py-4 flex items-center justify-between gap-3 bg-slate-950/80">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/dashboard')}
            className="text-xs sm:text-sm px-3 py-1.5 rounded-full border border-slate-700 text-slate-200 hover:bg-slate-800 transition"
          >
            ← Back to dashboard
          </button>
          <div>
            <h1 className="text-lg sm:text-xl font-semibold tracking-tight">
              {group.name}
            </h1>
            <p className="text-xs text-slate-400">
              Teacher: {group.created_by_name} • {group.membersCount || 0} members
            </p>
          </div>
        </div>
        <span className="text-xs px-3 py-1 rounded-full bg-slate-900 border border-slate-700 text-slate-200">
          Role: <span className="font-semibold capitalize">{userData?.role || 'student'}</span>
        </span>
      </div>

      <div className="px-4 sm:px-8 pb-6 pt-5 space-y-5">
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4">
          <h2 className="text-sm font-semibold mb-1">Group overview</h2>
          <p className="text-xs text-slate-400">
            {group.description || 'No description yet. Use the chat and sessions to plan what you will study together.'}
          </p>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 mb-6 border-b border-slate-800 pb-2">
          <button
            onClick={() => setActiveTab('chat')}
            className={`px-3 py-1.5 text-xs sm:text-sm rounded-full border transition ${activeTab === 'chat'
              ? 'bg-sky-500 text-white border-sky-400 shadow-sm'
              : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
          >
            Chat
          </button>
          <button
            onClick={() => setActiveTab('files')}
            className={`px-3 py-1.5 text-xs sm:text-sm rounded-full border transition ${activeTab === 'files'
              ? 'bg-sky-500 text-white border-sky-400 shadow-sm'
              : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
          >
            Files
          </button>
          <button
            onClick={() => setActiveTab('ai')}
            className={`px-3 py-1.5 text-xs sm:text-sm rounded-full border transition ${activeTab === 'ai'
              ? 'bg-sky-500 text-white border-sky-400 shadow-sm'
              : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
          >
            AI Tools
          </button>
          <button
            onClick={() => setActiveTab('sessions')}
            className={`px-3 py-1.5 text-xs sm:text-sm rounded-full border transition ${activeTab === 'sessions'
              ? 'bg-sky-500 text-white border-sky-400 shadow-sm'
              : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
          >
            Sessions & Live
          </button>
          <button
            onClick={() => setActiveTab('tutor')}
            className={`px-3 py-1.5 text-xs sm:text-sm rounded-full border transition ${activeTab === 'tutor'
              ? 'bg-sky-500 text-white border-sky-400 shadow-sm'
              : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
          >
            AI Tutor Chat
          </button>
        </div>

        {/* Chat Tab */}
        {activeTab === 'chat' && (
          <div className="bg-white rounded-lg shadow-md h-[600px] flex flex-col">
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-lg font-semibold text-gray-800">Group Chat</h3>
                <div className="flex items-center gap-2">
                  <div className={`w-2 h-2 rounded-full ${realtimeEnabled ? 'bg-green-500' : 'bg-yellow-500 animate-pulse'
                    }`} />
                  <span className="text-xs text-gray-500">
                    {realtimeEnabled ? 'Real-time' : 'Polling'}
                  </span>
                </div>
              </div>
              {messages.map((msg) => {
                const canDelete = userData && (
                  userData.id === msg.user_id || // Message sender
                  userData.role === 'teacher' || // Any teacher
                  group?.created_by === userData.id // Group creator
                );

                return (
                  <div
                    key={msg.id}
                    className={`flex ${msg.user_id === userData?.id ? 'justify-end' : 'justify-start'
                      }`}
                  >
                    <div
                      className={`max-w-xs lg:max-w-md px-4 py-2 rounded-lg relative group ${msg.user_id === userData?.id
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-200 text-gray-800'
                        } ${msg.id.toString().startsWith('temp-') ? 'opacity-75' : ''}`}
                    >
                      {/* Delete button - only visible to authorized users */}
                      {canDelete && (
                        <button
                          onClick={() => deleteMessage(msg.id)}
                          className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity duration-200 p-1 rounded hover:bg-black/20"
                          title="Delete message"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      )}

                      <p className="font-semibold text-sm mb-1 opacity-75">{msg.user_name}</p>
                      {msg.text && <p className='font-bold mb-2'>{msg.text}</p>}

                      {/* Display image */}
                      {msg.file_url && msg.file_type && msg.file_type.startsWith('image/') && (
                        <div className="mb-2">
                          <img
                            src={msg.file_url}
                            alt={msg.file_name || 'Shared image'}
                            className="max-w-full h-auto rounded-lg cursor-pointer"
                            onClick={() => window.open(msg.file_url, '_blank')}
                          />
                        </div>
                      )}

                      {/* Display file download link */}
                      {msg.file_url && (!msg.file_type || !msg.file_type.startsWith('image/')) && (
                        <div className="mb-2">
                          <a
                            href={msg.file_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`flex items-center gap-2 underline ${msg.user_id === userData?.id
                              ? 'text-blue-300 hover:text-blue-200'
                              : 'text-blue-600 hover:text-blue-800'
                              }`}
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                            </svg>
                            {msg.file_name || 'Shared file'}
                          </a>
                        </div>
                      )}

                      {msg.created_at && (
                        <p className="text-xs mt-1 opacity-75">
                          {msg.id.toString().startsWith('temp-') ? 'Sending...' : new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>
            <form onSubmit={sendMessage} className="border-t p-4">
              {/* File preview */}
              {chatFile && (
                <div className="mb-3 p-3 bg-gray-100 rounded-lg">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {chatFile.type.startsWith('image/') ? (
                        <img src={chatFilePreview} alt="Preview" className="h-12 w-12 object-cover rounded" />
                      ) : (
                        <div className="h-12 w-12 bg-gray-300 rounded flex items-center justify-center">
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                          </svg>
                        </div>
                      )}
                      <div>
                        <p className="text-sm font-medium text-gray-900">{chatFile.name}</p>
                        <p className="text-xs text-gray-500">{(chatFile.size / 1024 / 1024).toFixed(2)} MB</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={clearChatFile}
                      className="text-red-500 hover:text-red-700"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleChatFileSelect}
                  className="hidden"
                  accept="image/*,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx"
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                  </svg>
                </button>

                <input
                  type="text"
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  placeholder="Type a message..."
                  className="flex-1 text-black px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="submit"
                  disabled={messageSending || (!newMessage.trim() && !chatFile)}
                  className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 transition disabled:opacity-50"
                >
                  Send
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Files Tab */}
        {activeTab === 'files' && (
          <div className="bg-white text-black rounded-lg shadow-md p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-xl font-semibold">Uploaded Files</h3>
              {isTeacher ? <div>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  className="hidden"
                  accept=".pdf,.txt,.doc,.docx"
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition disabled:opacity-50"
                >
                  {uploading ? 'Uploading...' : 'Upload File'}
                </button>
              </div> : <h2 className="text-gray-700">Only teachers can upload files</h2>}
            </div>
            <div className="space-y-2">
              {files.map((file, index) => (
                <div
                  key={file.id || index}
                  className="flex items-center justify-between p-3 border rounded-lg hover:bg-gray-50"
                >
                  <span className="text-gray-700">{file.name}</span>
                  <div className='flex gap-10'>
                    <a
                      href={file.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      download
                      className="text-blue-600 hover:text-blue-800"
                    >
                      Download
                    </a>
                    {/* <div
                  className="cursor-pointer hover:scale-110 transition"
                  onClick={() => deleteFile(file)}
                  >❌</div> */}
                  </div>
                </div>
              ))}
              {files.length === 0 && (
                <p className="text-gray-500 text-center py-8">No files uploaded yet</p>
              )}
            </div>
          </div>
        )}

        {/* AI Tools Tab */}
        {activeTab === 'ai' && (
          <div className="bg-white text-black rounded-lg shadow-md p-6">
            <h3 className="text-xl font-semibold mb-4">AI Study Tools</h3>

            {/* File Selection */}
            <div className="mb-6">
              <div className="flex flex-col sm:flex-row gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <select
                    value={''}
                    onChange={(e) => {
                      const idx = Number(e.target.value);
                      if (!Number.isNaN(idx) && files[idx]) fetchFileContent(files[idx]);
                    }}
                    className="px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
                  >
                    <option value="">Load from uploaded files...</option>
                    {files.map((file, index) => (
                      <option key={index} value={index}>
                        {file.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {selectedFile && (
                <div className="flex items-center justify-between mb-3 text-sm">
                  <div className="text-gray-700">
                    Selected file: <span className="font-medium">{selectedFile.name}</span>
                    <span className="ml-2 text-xs text-gray-500">({selectedFile.source})</span>
                  </div>
                  <button
                    onClick={() => {
                      setSelectedFile(null);
                      setAiContent('');
                      // reset select input by forcing re-render value handled via empty string
                    }}
                    className="text-sm text-red-600 hover:underline"
                  >
                    Clear
                  </button>
                </div>
              )}

              <textarea
                value={aiContent}
                onChange={(e) => {
                  setAiContent(e.target.value);
                  setSelectedFile(null);
                }}
                placeholder="Enter content directly here or load from a file..."
                className="w-full px-4 py-2 border border-gray-300 rounded-lg h-32"
                rows="5"
              />
            </div>

            {/* AI Action Buttons */}
            <div className="flex gap-2 mb-6">
              <button
                onClick={handleAISummary}
                disabled={aiLoading}
                className="bg-purple-600 text-white px-4 py-2 rounded-lg hover:bg-purple-700 transition disabled:opacity-50"
              >
                Generate Summary
              </button>
              <button
                onClick={handleAIFlashcards}
                disabled={aiLoading}
                className="bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 transition disabled:opacity-50"
              >
                Generate Flashcards
              </button>
              <button
                onClick={handleAIQuiz}
                disabled={aiLoading}
                className="bg-orange-600 text-white px-4 py-2 rounded-lg hover:bg-orange-700 transition disabled:opacity-50"
              >
                Generate Quiz
              </button>
            </div>
            {aiLoading && (
              <div className="flex items-center gap-2 text-gray-500 text-sm">
                <p className="mt-4 text-gray-600">Generating AI content...</p>
              </div>
            )}

            {aiResult && !aiLoading && (
              <div className="border rounded-lg p-4 bg-gray-50">
                <h4 className="font-semibold mb-3">
                  {aiResult.type === 'summary' && 'Summary'}
                  {aiResult.type === 'flashcards' && 'Flashcards'}
                  {aiResult.type === 'quiz' && 'Quiz'}
                </h4>
                {aiResult.fileName && (
                  <p className="text-xs text-gray-500 mb-2">From file: <span className="font-medium">{aiResult.fileName}</span></p>
                )}

                {aiResult.type === 'summary' && (
                  <div className="whitespace-pre-wrap text-gray-700">
                    {aiResult.content}
                  </div>
                )}

                {aiResult.type === 'flashcards' && (
                  <div className="space-y-4">
                    {Array.isArray(aiResult.content) ? (
                      aiResult.content.map((card, index) => (
                        <div key={index} className="border rounded-lg p-4 bg-white">
                          <p className="font-semibold mb-2">Q: {card.question}</p>
                          <p className="text-gray-600">A: {card.answer}</p>
                        </div>
                      ))
                    ) : (
                      <pre className="whitespace-pre-wrap">{JSON.stringify(aiResult.content, null, 2)}</pre>
                    )}
                  </div>
                )}

                {aiResult?.type === 'quiz' && (
                  <div className="space-y-6">
                    {aiResult.content.map((q, qIndex) => (
                      <div
                        key={qIndex}
                        className="p-4 border rounded-lg bg-white"
                      >
                        {/* Question */}
                        <p className="font-semibold mb-3">
                          {qIndex + 1}. {q.question}
                        </p>

                        {/* Options */}
                        <div className="space-y-2">
                          {q.options.map((option, oIndex) => {
                            const selected = selectedAnswers[qIndex];
                            const isCorrect = oIndex === q.correctAnswer;
                            const isSelected = selected === oIndex;

                            let bg = 'bg-gray-100 hover:bg-gray-200';

                            // Only show colors after submission
                            if (quizSubmitted) {
                              if (isCorrect) bg = 'bg-green-200';
                              else if (isSelected) bg = 'bg-red-200';
                            }

                            return (
                              <button
                                key={oIndex}
                                onClick={() => handleOptionClick(qIndex, oIndex)}
                                disabled={quizSubmitted}
                                aria-pressed={isSelected}
                                className={`w-full text-left p-2 rounded transition ${bg}`}
                              >
                                <div className="flex items-center gap-3">
                                  <span
                                    className={`flex-shrink-0 h-5 w-5 rounded-full border flex items-center justify-center transition text-xs font-semibold \
                      ${isSelected ? 'bg-sky-600 border-sky-600 text-white' : 'bg-white border-gray-300 text-gray-600'}`}
                                  >
                                    {String.fromCharCode(65 + oIndex)}
                                  </span>

                                  <span className="flex-1">{option}</span>
                                  {quizSubmitted && isCorrect && (
                                    <span className="text-green-600 text-sm font-medium">✓ Correct</span>
                                  )}
                                  {quizSubmitted && isSelected && !isCorrect && (
                                    <span className="text-red-600 text-sm font-medium">✗ Incorrect</span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}

                    {/* Submit Button and Results */}
                    <div className="mt-6 pt-4 border-t">
                      {!quizSubmitted ? (
                        <button
                          onClick={handleSubmitQuiz}
                          disabled={Object.keys(selectedAnswers).length !== aiResult.content.length}
                          className="w-full sm:w-auto px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition"
                        >
                          Submit Quiz ({Object.keys(selectedAnswers).length}/{aiResult.content.length} answered)
                        </button>
                      ) : (
                        <div className="space-y-4">
                          <div className="p-4 bg-blue-50 rounded-lg">
                            <h3 className="font-semibold text-blue-900 mb-2">Quiz Results</h3>
                            <p className="text-blue-800">
                              You scored {Object.entries(selectedAnswers).filter(([qIndex, answer]) =>
                                aiResult.content[qIndex].correctAnswer === answer
                              ).length} out of {aiResult.content.length} questions correctly!
                            </p>
                          </div>
                          <button
                            onClick={handleResetQuiz}
                            className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 transition"
                          >
                            Reset Quiz
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

              </div>
            )}
          </div>
        )}

        {/* Sessions & Live Tab */}
        {activeTab === 'sessions' && (
          <div className="bg-white rounded-lg shadow-md p-6 text-black">
            <div className="flex flex-col lg:flex-row gap-8">
              {isTeacher && (
                <div className="lg:w-1/3 border rounded-lg p-4 bg-gradient-to-br from-blue-50 to-indigo-50">
                  <h3 className="text-lg font-semibold mb-4">Create Study Session</h3>
                  {sessionError && (
                    <p className="mb-2 text-sm text-red-600">{sessionError}</p>
                  )}
                  <form onSubmit={createSession} className="space-y-3">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Session Title
                      </label>
                      <input
                        type="text"
                        value={sessionTitle}
                        onChange={(e) => setSessionTitle(e.target.value)}
                        className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
                        placeholder="e.g. Algebra Revision"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Description
                      </label>
                      <textarea
                        value={sessionDescription}
                        onChange={(e) => setSessionDescription(e.target.value)}
                        rows={3}
                        className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
                        placeholder="What will you cover in this session?"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Start Time
                      </label>
                      <input
                        type="datetime-local"
                        value={sessionStartTime}
                        onChange={(e) => setSessionStartTime(e.target.value)}
                        className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={sessionLoading}
                      className="w-full bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700 transition disabled:opacity-50"
                    >
                      {sessionLoading ? 'Scheduling...' : 'Schedule Session'}
                    </button>
                  </form>
                </div>
              )}

              <div className={isTeacher ? 'lg:w-2/3' : 'w-full'}>
                <h3 className="text-lg font-semibold mb-4">Upcoming Sessions</h3>
                <div className="space-y-3">
                  {sessions.map((session) => (
                    <div
                      key={session.id}
                      className="border rounded-lg p-4 hover:bg-gray-50"
                    >
                      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                        <div>
                          <h4 className="font-semibold text-gray-800">{session.title}</h4>
                          {session.description && (
                            <p className="text-sm text-gray-600 mt-1">
                              {session.description}
                            </p>
                          )}
                          <p className="text-xs text-gray-500 mt-2">
                            Starts:{' '}
                            {session.start_time
                              ? new Date(session.start_time).toLocaleString()
                              : 'Not set'}
                          </p>
                          <p className="text-xs text-gray-500">
                            Host: {session.created_by_name}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => handleJoinClick(session)}
                            className="bg-emerald-600 text-white px-4 py-2 rounded-lg hover:bg-emerald-700 transition"
                          >
                            Join Live Meeting
                          </button>

                          {isTeacher && (
                            <button
                              onClick={() => viewAttendance(session)}
                              className="bg-indigo-600 text-white px-4 py-2 rounded-lg hover:bg-indigo-700 transition"
                            >
                              Attendance
                            </button>
                          )}

                          {isTeacher && (
                            <>
                              {/* Check if browser supports recording */}
                              {!navigator.mediaDevices || !window.MediaRecorder ? (
                                <span className="text-xs text-gray-500 bg-gray-100 px-2 py-1 rounded">
                                  Recording not supported in this browser
                                </span>
                              ) : isRecording && currentSession?.id === session.id ? (
                                <button
                                  onClick={stopRecording}
                                  className="bg-red-600 text-white px-4 py-2 rounded-lg hover:bg-red-700 transition"
                                  disabled={isProcessing}
                                >
                                  {isProcessing ? 'Processing...' : 'Stop Recording'}
                                </button>
                              ) : (
                                <button
                                  onClick={() => startRecording(session)}
                                  className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition"
                                  disabled={isRecording}
                                >
                                  Record Session
                                </button>
                              )}
                            </>
                          )}                          <button
                            onClick={() => deleteLiveMeeting(session)}
                            className="bg-red-600 text-white px-4 py-2 rounded-lg hover:bg-red-700 transition"
                          >
                            Delete Meeting
                          </button>
                          <button
                            onClick={async () => {
                              const url = getJitsiPublicUrl(session);
                              try {
                                await navigator.clipboard.writeText(url);
                                alert('Meeting link copied to clipboard');
                              } catch {
                                // fallback
                                prompt('Copy this meeting link:', url);
                              }
                            }}
                            className="bg-gray-200 text-gray-800 px-3 py-2 rounded-lg hover:bg-gray-300 transition text-sm"
                          >
                            Copy link
                          </button>
                        </div>
                      </div>

                      {session.recording_path && (
                        <div className="mt-4 pt-4 border-t border-gray-100 w-full">
                          <h5 className="text-sm font-semibold text-gray-700 mb-2">Recording</h5>
                          {recordingUrls[session.id] ? (
                            <audio controls src={recordingUrls[session.id]} className="w-full" />
                          ) : (
                            <button
                              onClick={() => loadRecordingUrl(session)}
                              className="bg-gray-200 text-gray-800 px-3 py-2 rounded-lg hover:bg-gray-300 transition text-sm"
                            >
                              Load Recording
                            </button>
                          )}
                          <div className="mt-2 flex gap-2">
                            <button
                              onClick={() => generateSummaryFromRecording(session)}
                              disabled={!!summaryLoading[session.id]}
                              className="bg-purple-600 text-white px-3 py-2 rounded-lg hover:bg-purple-700 transition text-sm disabled:opacity-50"
                            >
                              {summaryLoading[session.id] ? 'Generating Summary...' : (session.ai_summary ? 'Regenerate Summary' : 'Generate AI Summary')}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* AI Summary & Transcript */}
                      {(session.ai_summary || session.transcript) && (
                        <div className="mt-4 pt-4 border-t border-gray-100 w-full">
                          {session.ai_summary && (
                            <div className="mb-3">
                              <h5 className="text-sm font-semibold text-gray-700 mb-1">AI Summary</h5>
                              <div className="bg-purple-50 p-3 rounded-lg text-sm text-gray-700 whitespace-pre-wrap">
                                {session.ai_summary}
                              </div>
                            </div>
                          )}

                          {session.transcript && (
                            <details className="text-sm">
                              <summary className="cursor-pointer text-blue-600 hover:text-blue-800 font-medium">
                                View Full Transcript
                              </summary>
                              <div className="mt-2 p-3 bg-gray-50 rounded-lg text-gray-600 max-h-60 overflow-y-auto whitespace-pre-wrap">
                                {session.transcript}
                              </div>
                            </details>
                          )}
                        </div>
                      )}
                    </div>
                  ))}

                  {sessions.length === 0 && (
                    <p className="text-gray-500 text-center py-8">
                      No sessions scheduled yet.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* AI Tutor Chat Tab */}
        {activeTab === 'tutor' && (
          <div className="bg-white rounded-lg shadow-md p-6 flex flex-col h-[600px] text-black">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-xl font-semibold">AI Tutor</h3>
                <p className="text-sm text-gray-500">
                  Ask questions about your topics, homework, or exam prep.
                </p>
              </div>
              <span className="text-xs px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                Available for teachers & students
              </span>
            </div>

            <div className="flex-1 overflow-y-auto border rounded-lg p-4 bg-gray-50 space-y-3 mb-4">
              {tutorMessages.length === 0 && (
                <p className="text-gray-500 text-sm">
                  Start the conversation by asking something! Your AI tutor is here to help you study and understand your material better.
                </p>
              )}

              {tutorMessages.map((msg, index) => (
                <div
                  key={`${msg.role}-${index}`}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'
                    }`}
                >
                  <div
                    className={`max-w-xl px-3 py-2 rounded-2xl text-sm shadow-sm ${msg.role === 'user'
                      ? 'bg-blue-600 text-white rounded-br-none'
                      : 'bg-white text-gray-800 rounded-bl-none'
                      }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  </div>
                </div>
              ))}

              {tutorLoading && (
                <div className="flex items-center gap-2 text-gray-500 text-sm">
                  <span className="inline-block h-2 w-2 rounded-full bg-gray-400 animate-pulse" />
                  <span>AI tutor is thinking...</span>
                </div>
              )}
            </div>

            <form onSubmit={sendTutorMessage} className="mt-auto">
              <div className="flex gap-2">
                <textarea
                  value={tutorInput}
                  onChange={(e) => setTutorInput(e.target.value)}
                  rows={2}
                  className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  placeholder="Ask a question or request a study explanation..."
                />
                <button
                  type="submit"
                  disabled={tutorLoading}
                  className="self-end bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 transition disabled:opacity-50"
                >
                  {tutorLoading ? 'Sending...' : 'Send'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Password Confirmation Modal */}

      {/* Join Meeting Modal */}
      {showJoinModal && (
        <div className="fixed inset-0 bg-black bg-opacity-70 flex items-center justify-center z-50">
          <div className="bg-white text-black rounded-lg p-6 w-96 max-w-full mx-4 shadow-xl">
            <h3 className="text-xl font-bold mb-4">Join Session</h3>
            <p className="text-sm text-gray-600 mb-4">
              Please enter your details to join the live session.
            </p>
            <form onSubmit={submitJoinDetails} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">Name</label>
                <input
                  type="text"
                  required
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  className="w-full mt-1 px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
                  placeholder="Your Name"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Role Number</label>
                <input
                  type="text"
                  required
                  value={joinRoleNo}
                  onChange={(e) => setJoinRoleNo(e.target.value)}
                  className="w-full mt-1 px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
                  placeholder="e.g. 12345"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowJoinModal(false);
                    setJoiningSession(null);
                  }}
                  className="px-4 py-2 text-gray-700 bg-gray-200 rounded-lg hover:bg-gray-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                >
                  Join Now
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Attendance View Modal */}
      {showAttendanceModal && (
        <div className="fixed inset-0 bg-black bg-opacity-70 flex items-center justify-center z-50">
          <div className="bg-white text-black rounded-lg p-6 w-[600px] max-w-full mx-4 shadow-xl max-h-[80vh] flex flex-col">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-xl font-bold">Session Attendance</h3>
              <button
                onClick={() => setShowAttendanceModal(false)}
                className="text-gray-500 hover:text-gray-700"
              >
                ✕
              </button>
            </div>

            {viewingAttendanceSession && (
              <div className="mb-4 p-3 bg-blue-50 rounded-lg">
                <p className="font-medium text-blue-900">{viewingAttendanceSession.title}</p>
                <p className="text-xs text-blue-700">
                  {new Date(viewingAttendanceSession.start_time).toLocaleString()}
                </p>
              </div>
            )}

            <div className="flex-1 overflow-y-auto">
              {loadingAttendance ? (
                <div className="flex justify-center py-8">
                  <div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full"></div>
                </div>
              ) : attendanceList.length === 0 ? (
                <p className="text-center text-gray-500 py-8">No attendance records found.</p>
              ) : (
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-gray-100 sticky top-0">
                    <tr>
                      <th className="px-4 py-2 font-medium text-gray-700">Name</th>
                      <th className="px-4 py-2 font-medium text-gray-700">Role No</th>
                      <th className="px-4 py-2 font-medium text-gray-700">Joined At</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {attendanceList.map((record) => (
                      <tr key={record.id} className="hover:bg-gray-50">
                        <td className="px-4 py-2">{record.student_name}</td>
                        <td className="px-4 py-2">{record.role_number}</td>
                        <td className="px-4 py-2 text-gray-500">
                          {new Date(record.joined_at).toLocaleTimeString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="mt-4 pt-3 border-t flex justify-end">
              <button
                onClick={() => setShowAttendanceModal(false)}
                className="px-4 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {showPasswordModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-96 max-w-full mx-4">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">
              Teacher Verification Required
            </h3>
            <p className="text-sm text-gray-600 mb-4">
              As a teacher, you need to verify your identity to perform this action.
            </p>

            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Enter your password:
              </label>
              <input
                type="password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                className="w-full text-black px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="Enter your login password"
                autoFocus
              />
              {passwordError && (
                <p className="text-red-500 text-sm mt-2">{passwordError}</p>
              )}
            </div>

            <div className="flex gap-3 justify-end">
              <button
                onClick={() => {
                  setShowPasswordModal(false);
                  setPasswordAction(null);
                  setPasswordInput('');
                  setPasswordError('');
                }}
                className="px-4 py-2 text-gray-700 bg-gray-200 rounded-lg hover:bg-gray-300 transition"
              >
                Cancel
              </button>
              <button
                onClick={executePasswordAction}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition"
              >
                Verify & Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudyGroup;
