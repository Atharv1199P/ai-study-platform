// Client wrapper: POST signedUrl (preferred) or form-data with `file` to configured Edge Function
import { supabase } from './supabase';

export const transcribeRecording = async (audioBlob, signedUrl) => {
  const url = import.meta.env.VITE_TRANSCRIBE_URL || '';
  if (!url) {
    // Return demo mode transcript instead of null
    return 'Demo mode: Transcription requires VITE_TRANSCRIBE_URL configuration. This is a placeholder transcript for demonstration purposes.';
  }

  try {
    // Check if we're in demo mode
    if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY) {
      return 'Demo mode: Transcription requires Supabase configuration. This is a placeholder transcript for demonstration purposes.';
    }
    
    // Get the current session token
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;

    if (signedUrl) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ signedUrl }),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`Transcription function error ${res.status}: ${txt}`);
      }
      const data = await res.json();
      return data?.transcript || null;
    }

    // Fallback: send audio blob as form-data
    const form = new FormData();
    form.append('file', audioBlob, 'recording.webm');
    const res = await fetch(url, { 
      method: 'POST', 
      headers: {
        'Authorization': `Bearer ${token}`
      },
      body: form 
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Transcription function error ${res.status}: ${txt}`);
    }
    const data = await res.json();
    return data?.transcript || null;
  } catch (err) {
    console.error('transcribeRecording client error', err);
    throw err;
  }
};

export default { transcribeRecording };
