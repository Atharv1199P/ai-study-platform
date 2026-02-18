// Groq direct fetch using Vite dev proxy to avoid Cloudflare cookie warnings
const MODEL = 'llama-3.3-70b-versatile';

let lastCall = 0;
const COOLDOWN = 1000;

const waitCooldown = async () => {
  const now = Date.now();
  const diff = now - lastCall;
  if (diff < COOLDOWN) {
    await new Promise((r) => setTimeout(r, COOLDOWN - diff));
  }
  lastCall = Date.now();
};

const generate = async (messages, jsonMode = false) => {
  // Check if we're in demo mode
  if (!import.meta.env.VITE_GROQ_API_KEY) {
    return 'Demo mode: AI features require VITE_GROQ_API_KEY configuration. This is a placeholder response for demonstration purposes.';
  }

  await waitCooldown();
  const body = {
    model: MODEL,
    messages,
    temperature: 0.7,
  };
  if (jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  try {
    const res = await fetch('/groq/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${import.meta.env.VITE_GROQ_API_KEY}`,
      },
      body: JSON.stringify(body),
      credentials: 'omit',
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Groq API error ${res.status}: ${errText}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content || '';
  } catch (err) {
    if (err.status === 429) {
      throw new Error('Groq rate limit reached. Please wait a moment.');
    }
    throw err;
  }
};

// ---------------- FEATURES ----------------

export const generateSummary = async (content) => {
  const prompt = `Summarize the following study notes in simple language with bullet points:\n\n${content.slice(0, 6000)}`;

  const messages = [
    { role: 'system', content: 'You are a helpful study assistant. Create concise summaries.' },
    { role: 'user', content: prompt }
  ];

  return await generate(messages);
};

export const generateFlashcards = async (content) => {
  // Check if we're in demo mode
  if (!import.meta.env.VITE_GROQ_API_KEY) {
    return [
      { question: "Demo Question 1", answer: "This is a demo answer for demonstration purposes." },
      { question: "Demo Question 2", answer: "AI features require VITE_GROQ_API_KEY configuration." },
      { question: "Demo Question 3", answer: "This is placeholder content for flashcards." }
    ];
  }

  const prompt = `Create 10 flashcards from the following content.
Respond ONLY in JSON format with this structure:
{
  "flashcards": [
    { "question": "Question here", "answer": "Answer here" }
  ]
}

Content:
${content.slice(0, 4000)}`;

  const messages = [
    { role: 'system', content: 'You are a helpful study assistant. output JSON only.' },
    { role: 'user', content: prompt }
  ];

  const text = await generate(messages, true);

  try {
    const parsed = JSON.parse(text);
    return parsed.flashcards || parsed;
  } catch (e) {
    // Fallback parsing if JSON mode fails or returns extra text
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      return parsed.flashcards || parsed;
    }
    throw new Error('Failed to parse flashcards JSON');
  }
};

export const generateQuiz = async (content) => {
  // Check if we're in demo mode
  if (!import.meta.env.VITE_GROQ_API_KEY) {
    return [
      {
        question: "Demo Quiz Question 1",
        options: ["Demo Option A", "Demo Option B", "Demo Option C", "Demo Option D"],
        correctAnswer: 0
      },
      {
        question: "What is required for AI features?",
        options: ["No configuration", "VITE_GROQ_API_KEY", "Only frontend", "Database only"],
        correctAnswer: 1
      }
    ];
  }

  const prompt = `
Generate 5 Multiple Choice Questions (MCQ) from the content.
Respond ONLY in JSON format with this structure:
{
  "quiz": [
    {
      "question": "Question text",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctAnswer": 0
    }
  ]
}
Note: correctAnswer is the index (0-3) of the correct option.

Content:
${content.slice(0, 4000)}
`;

  const messages = [
    { role: 'system', content: 'You are a helpful study assistant. Output JSON only.' },
    { role: 'user', content: prompt }
  ];

  const text = await generate(messages, true);

  try {
    const parsed = JSON.parse(text);
    return parsed.quiz || parsed;
  } catch (e) {
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      return parsed.quiz || parsed;
    }
    throw new Error('Failed to parse quiz JSON');
  }
};

export const chatWithTutor = async (messages) => {
  // Check if we're in demo mode
  if (!import.meta.env.VITE_GROQ_API_KEY) {
    // Get the last user message to provide a contextual response
    const lastUserMessage = messages.filter(m => m.role === 'user').pop();
    const userQuery = lastUserMessage?.content?.toLowerCase() || '';
    
    // Provide contextual responses based on common queries
    if (userQuery.includes('time') || userQuery.includes('date')) {
      const now = new Date();
      return {
        role: 'assistant',
        content: `The current date and time is ${now.toLocaleString()}. How can I help you with your studies today?`
      };
    }
    
    if (userQuery.includes('hello') || userQuery.includes('hi')) {
      return {
        role: 'assistant',
        content: 'Hello! I\'m your AI study tutor. I can help you with your questions and assist with your learning materials. What would you like to know?'
      };
    }
    
    if (userQuery.includes('math') || userQuery.includes('maths')) {
      return {
        role: 'assistant',
        content: 'I\'d be happy to help you with Mathematics! I can assist with various topics including algebra, geometry, calculus, statistics, and more. What specific math topic or problem are you working on?'
      };
    }
    
    // Default helpful response
    return {
      role: 'assistant',
      content: 'I\'m your AI study tutor and I\'m here to help you learn! I can answer questions about your study materials, help with homework, explain concepts, and assist with your learning journey. What subject or topic would you like help with today?'
    };
  }

  // Convert existing messages to Groq format if needed, though they match {role, content}
  const systemMessage = {
    role: 'system',
    content: 'You are a friendly and knowledgeable AI tutor. You have access to real-time context from the study group, including chat messages and shared files. You can help with study materials, answer questions about the group activity, and also answer general questions. Keep answers concise and helpful.'
  };

  const conversation = [systemMessage, ...messages];

  const reply = await generate(conversation);
  return { role: 'assistant', content: reply };
};
