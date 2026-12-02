# Lion AI

A minimalist, mobile-first AI chat app (installable PWA) that runs on free open models: DeepSeek, Qwen, Gemma, NVIDIA Nemotron and more. Every free chat model OpenRouter offers is loaded automatically, so new free models appear when you tap **Load models**.

## Human vs AI game (opens first)
- **You against an AI, first to 5 points.** A question appears in the middle. You type your answer on the green **Human** side while an AI answers on the blue **AI** side (you can't type there). Each answer is limited to 300 characters.
- **Questions** are quick and fun: simple math, trivia, riddles, and things AIs are bad at, such as counting letters, spelling words backwards, trick questions, grammar fixes, and typing a message that sounds like a real person.
- **Scoring:** questions with one right answer (math, counting, trivia, riddles, grammar fixes…) are a race: the first correct answer ends the round and gets the point, with no vote. A wrong answer doesn't end the round, it just puts that side out, and if both are wrong it's a draw. Only open questions with no single right answer (like "sound human") go to a vote: you and an AI referee each pick a winner, and if you disagree it's a draw.
- **Built-in keyboard:** the game has its own Android-style keyboard, always on screen so nothing changes size: number row, QWERTY letters, Shift (tap for one capital, double-tap for caps lock, automatic capitals at the start and after . ! ?), Backspace (hold to keep deleting), two symbol pages (?123 and =\<), comma, space (double space types ". "), period and Done. Your phone's own keyboard stays hidden in the game; a physical keyboard still works.
- **Easy to read:** the question is sized to fill its box on as few, wide lines as possible, sums like 2 + 8 × 8 never break across lines, and quoted words are highlighted.
- **AI control ON:** each round the AI weighs how hard the question is against how much time it has compared with you (your usual answer time vs. its fastest model), decides whether speed, being right, or both matter most, and picks the mode, thinking level, Verify, Research and model to match, with a bit of randomness. To stay cheap it usually uses one quick model; Verify (+1 call) and Council (+3 calls) are saved for hard questions when you're slow enough to give it time. The bottom bar says what it picked and why.
- **Casual answers count:** short answers with typos or loose grammar still win if they're right and fast. Only grammar questions need good grammar.
- **AI control OFF:** you set those yourself and can pick the model.
- The chat app is still there: tap the chat bubble at the top to switch, and the game controller icon to switch back. **+** starts a new match in the game or a new chat in the chat.

## Chat features
- **DeepSeek V4 Flash**: whenever it is in your model list, Auto uses it first for every kind of prompt. Its free version was removed from OpenRouter, so to use it untick **Free models only** in Settings and add a little credit on OpenRouter (it is one of the cheapest models).
- **Auto routing**: detects the kind of prompt (code, math, research, creative, general) and picks the best-fitting model, with automatic fallback if one is busy.
- **Thinking levels**: Low / Med / High change the model choice, the reasoning effort sent to reasoning models, and the answer style. Model reasoning is shown in a collapsible block.
- **Compare**: three different models answer side by side (swipe between them).
- **Council**: three models answer, then a reasoning model compares them, fixes errors and writes one final verdict.
- **Verify**: after the answer, two models from other companies double-check it. If they find problems, the answer is rewritten with the fixes; if not, it is marked Verified. Works with Auto and Council (Council + Verify uses up to 6 models on one prompt).
- **Research**: pulls Wikipedia sources and has the model cite them as [n].
- **Models tab**: tap the title to see which models your prompt will use and how they work together (answer, backups, council members, judge), live status while they run, and every available model grouped by company with its abilities and context size. Tap a model to pin it so Auto always uses it. The current model is always shown under the title.
- Streaming answers, Markdown and code rendering, stop button, chat memory on device.
- Fits an Android screen in portrait and landscape without page scrolling; works offline as an app shell.

## Run it
1. Get a free API key at https://openrouter.ai/keys (or run Ollama locally).
2. Serve the folder, e.g. `python3 -m http.server`, or enable GitHub Pages on this repo.
3. Open it on your phone → Settings → paste key → **Load models**.
4. In Chrome on Android: menu → **Add to Home screen** to install it as an app.

Your key is stored only in your browser's local storage.
