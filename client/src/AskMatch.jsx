import React, { useRef, useState } from "react";

export default function AskMatch({ apiUrl, matchId }) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const recognition = useRef(null);
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  async function ask(event) {
    event.preventDefault();
    if (!question.trim()) return;
    setBusy(true);
    setAnswer("");
    try {
      const response = await fetch(`${apiUrl}/api/matches/${matchId}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: question.trim() })
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      setAnswer(data.answer || "No answer is available.");
    } catch {
      setAnswer("Could not reach the match assistant. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function listen() {
    if (!SpeechRecognition) return;
    if (listening) {
      recognition.current?.stop();
      return;
    }
    const speech = new SpeechRecognition();
    recognition.current = speech;
    speech.lang = "en-IN";
    speech.onresult = event => setQuestion(event.results[0][0].transcript);
    speech.onend = () => setListening(false);
    speech.onerror = () => {
      setListening(false);
      setAnswer("Voice input is unavailable. You can type your question.");
    };
    try {
      speech.start();
      setListening(true);
    } catch {
      setAnswer("Voice input is unavailable. You can type your question.");
    }
  }

  return (
    <section className="side-card ask-card">
      <h3>Ask the match</h3>
      <p>Ask about the recorded score, wickets or top scorer.</p>
      <form onSubmit={ask}>
        <label htmlFor="match-question">Your question</label>
        <input id="match-question" value={question} maxLength={300}
          onChange={event => setQuestion(event.target.value)}
          placeholder="Who is the top scorer?" required />
        <div className="ask-actions">
          <button type="submit" disabled={busy}>{busy ? "Asking…" : "Ask"}</button>
          {SpeechRecognition && <button type="button" onClick={listen}>
            {listening ? "Stop listening" : "Voice input"}
          </button>}
        </div>
      </form>
      <p role="status" aria-live="polite">{answer}</p>
    </section>
  );
}
