# AI Group Study Organization Website

A complete collaborative platform where students and teachers can create study groups, chat in real-time, upload study notes, and use AI-powered tools for learning.

## Tech Stack

- **Frontend**: React + Vite, Tailwind CSS, React Router v6
- **Backend**: Supabase (Auth, Database, Realtime, Storage)
- **AI**: Groq API (llama-3.3-70b-versatile)

## Features

### Authentication
- User registration and login
- Role-based access (Teacher/Student)
- Protected routes

### Dashboard
- View all joined study groups
- Create new study groups (Teachers)
- Join groups using Group ID
- Real-time group updates

### Study Groups
- **Real-time Chat**: Instant messaging with timestamps
- **File Upload**: Upload PDF, text, and document files
- **Live Sessions**:
  - Schedule and join live video meetings (Jitsi Meet)
  - **Audio Recording**: Teachers can record sessions
  - **Auto-Transcription**: AI converts speech to text
  - **Smart Summary**: AI generates study notes from the session
  - **Attendance**: Track who joined the session
- **AI Tools**:
  - **Summary**: Generate concise summaries of study notes
  - **Flashcards**: Create interactive flashcards from content
  - **Quiz**: Generate multiple-choice questions with answers
  - **AI Tutor Chat**: Interactive chat with AI tutor

### Teacher Features
- Create and manage study groups
- Full access to all AI features
- View all group members

### Student Features
- Join study groups
- Participate in group chats
- Upload and share study materials
- Use AI tools for learning

## Project Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Supabase Setup

1. Go to [Supabase](https://supabase.com/)
2. Create a new project
3. Copy your **Project URL** and **anon public key**
4. Create the following tables: `users`, `groups`, `group_members`, `messages`, `files`, `sessions`
5. Create a Storage bucket named `group-files` (public)

### 3. Groq Setup

1. Go to [Groq](https://groq.com/)
2. Create an account or sign in
3. Navigate to API Keys section
4. Create a new API key
5. Copy the API key

### 4. Environment Variables

Create a `.env` file in the root directory:

```env
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
VITE_GROQ_API_KEY=your_groq_api_key
```

### 5. Supabase Database & Realtime

- Enable Realtime on `messages` and `sessions` tables if not already enabled.
- Ensure RLS policies allow authenticated users to read/write rows they are part of (groups, messages, files, sessions).

## Running the Project

### Development

```bash
npm run dev
```

The app will be available at `http://localhost:5173`

### Build for Production

```bash
npm run build
```

### Preview Production Build

```bash
npm run preview
```

## Project Structure

```
src/
├── components/
│   ├── Layout.jsx              # Main layout component
│   └── ProtectedRoute.jsx      # Route protection component
├── context/
│   └── AuthContext.jsx         # Authentication context
├── pages/
│   ├── Login.jsx               # Login page
│   ├── Register.jsx            # Registration page
│   ├── Dashboard.jsx           # Main dashboard
│   ├── StudyGroup.jsx          # Study group page
│   └── Welcome.jsx             # Welcome page
├── services/
│   ├── supabase.js             # Supabase client
│   ├── openai.js               # Groq API integration
│   ├── fileParser.js           # File parsing utilities
│   └── transcription.js        # Audio transcription service
├── App.jsx                     # Main app component with routing
├── main.jsx                    # Entry point
└── index.css                   # Global styles
```

## Usage Guide

### For Teachers

1. **Register** as a Teacher
2. **Create a Study Group** from the dashboard
3. **Share the Group ID** with students
4. **Upload study materials** in the Files tab
5. **Use AI Tools** to generate summaries, flashcards, and quizzes
6. **Chat** with students in real-time

### For Students

1. **Register** as a Student
2. **Join a Study Group** using the Group ID provided by your teacher
3. **View and download** uploaded files
4. **Use AI Tools** to study uploaded materials
5. **Chat** with group members

## AI Features

### Summary
- Select a file or paste content
- Click "Generate Summary"
- Get a concise bullet-point summary

### Flashcards
- Select a file or paste content
- Click "Generate Flashcards"
- Get 10 flashcards in Q&A format

### Quiz
- Select a file or paste content
- Click "Generate Quiz"
- Get 5 multiple-choice questions with correct answers highlighted

## Troubleshooting

### Supabase Errors
- Ensure Supabase URL and anon key are correct
- Check table structures and RLS policies
- Verify Realtime is enabled for messages and sessions
- For audio recording issues, ensure the `session-recordings` bucket exists and has correct policies (see [TROUBLESHOOTING_LIVE_SESSIONS.md](TROUBLESHOOTING_LIVE_SESSIONS.md))
### Groq Errors
- Verify your API key is correct
- Check your Groq account has credits
- Ensure the API key has proper permissions

### Build Errors
- Clear `node_modules` and reinstall: `rm -rf node_modules && npm install`
- Check Node.js version (recommended: v18+)

### Group Creation Issues
- See [TROUBLESHOOTING_GROUPS.md](TROUBLESHOOTING_GROUPS.md) for detailed troubleshooting
- Verify user roles in the profiles table
- Check that RLS policies are correctly configured

### Audio Storage Testing
- Run `npm run test:audio-storage` to verify audio recording storage functionality
- This test checks if the `session-recordings` bucket exists and if files can be uploaded/downloaded
## Deployment

### Vercel
1. Push code to GitHub
2. Import project in Vercel
3. Add environment variables
4. Deploy

### Netlify
1. Push code to GitHub
2. Import project in Netlify
3. Add environment variables
4. Deploy

### Static hosting (Vercel/Netlify/others)
- Build with `npm run build` and deploy the `dist` folder

## License

MIT License

## Support

For issues or questions, please create an issue in the repository.
