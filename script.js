document.addEventListener('DOMContentLoaded', () => {
    // Set your Gemini API key here to enable live AI mode
    const API_KEY = "YOUR_API_KEY_HERE";

    const evaluateBtn  = document.getElementById('evaluate-btn');
    const fileInput    = document.getElementById('file-input');
    const fileDropArea = document.getElementById('file-drop-area');
    const fileNameText = document.getElementById('file-name-text');
    const resultsContent = document.getElementById('results-content');
    const evalStatus   = document.getElementById('eval-status');
    const btnLoader    = document.getElementById('btn-loader');
    const btnText      = document.getElementById('btn-text');

    let selectedFile = null;

    // ── File Upload Logic ──
    fileInput.addEventListener('change', handleFileSelection);
    
    fileDropArea.addEventListener('dragover', (e) => {
        e.preventDefault();
        fileDropArea.classList.add('dragover');
    });

    fileDropArea.addEventListener('dragleave', () => {
        fileDropArea.classList.remove('dragover');
    });

    fileDropArea.addEventListener('drop', (e) => {
        e.preventDefault();
        fileDropArea.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            fileInput.files = e.dataTransfer.files;
            handleFileSelection();
        }
    });

    function handleFileSelection() {
        if (fileInput.files && fileInput.files.length > 0) {
            selectedFile = fileInput.files[0];
            fileNameText.textContent = selectedFile.name;
            fileDropArea.classList.add('has-file');
            
            // Change icon to a check or document mark
            const icon = fileDropArea.querySelector('.file-icon');
            icon.className = 'fa-solid fa-file-circle-check file-icon';
        } else {
            selectedFile = null;
            fileNameText.textContent = "Drag & drop a file here or click to browse";
            fileDropArea.classList.remove('has-file');
            const icon = fileDropArea.querySelector('.file-icon');
            icon.className = 'fa-solid fa-cloud-arrow-up file-icon';
        }
    }

    // ── Main Button ──
    evaluateBtn.addEventListener('click', async () => {
        if (!selectedFile) {
            alert('Please provide a student document (PDF, Word, Image, or TXT).');
            return;
        }

        setLoading(true);

        try {
            let fileTextContext = "";
            let fileData = null;

            const fileType = selectedFile.type;
            const fileName = selectedFile.name.toLowerCase();

            // Handle TXT Files
            if (fileType === "text/plain" || fileName.endsWith(".txt")) {
                fileTextContext = await selectedFile.text();
            } 
            // Handle PDF
            else if (fileType === "application/pdf" || fileName.endsWith(".pdf")) {
                const base64Str = await readAsBase64(selectedFile);
                fileData = {
                    inlineData: { data: base64Str, mimeType: "application/pdf" }
                };
            }
            // Handle Images
            else if (fileType.startsWith("image/") || fileName.endsWith(".jpg") || fileName.endsWith(".jpeg") || fileName.endsWith(".png")) {
                const base64Str = await readAsBase64(selectedFile);
                fileData = {
                    inlineData: { data: base64Str, mimeType: fileType || "image/jpeg" }
                };
            }
            // Handle Basic Doc/Docx (Sends as text approximation to Gemini if possible, or alerts)
            // Gemini doesn't fully natively support raw DOCX in REST API text parts.
            // As a basic workaround, we'll try to have it evaluate it if we pass it as a generic attachment, 
            // but alert the user if extraction fails.
            else if (fileName.endsWith(".doc") || fileName.endsWith(".docx") || fileType.includes("wordprocessingml")) {
                 const base64Str = await readAsBase64(selectedFile);
                 fileData = {
                    inlineData: { data: base64Str, mimeType: fileType || "application/octet-stream" }
                 };
            }
            else {
                alert("Unsupported file type. Please upload a PDF, Image, Word document, or TXT file.");
                setLoading(false);
                return;
            }

            const isLive = API_KEY && API_KEY !== "YOUR_API_KEY_HERE";

            const result = isLive
                ? await liveEvaluate(fileTextContext, fileData)
                : await mockEvaluate(selectedFile.name);

            renderReport(result);
            setStatus('Evaluation Complete', 'success');
        } catch (err) {
            console.error(err);
            setStatus('Evaluation Failed', 'error');
            alert('Error: ' + err.message);
        } finally {
            setLoading(false);
        }
    });

    function readAsBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = () => {
                // Remove the "data:application/pdf;base64," prefix
                const result = reader.result.split(',')[1];
                resolve(result);
            };
            reader.onerror = error => reject(error);
        });
    }

    // ── Loading State ──
    function setLoading(on) {
        evaluateBtn.disabled = on;
        btnText.style.display = on ? 'none' : 'flex';
        btnLoader.style.display = on ? 'block' : 'none';
        if (on) setStatus('Analyzing…', '');
    }

    function setStatus(text, cls) {
        evalStatus.textContent = text;
        evalStatus.className = 'status-badge' + (cls ? ' ' + cls : '');
    }

    // ── Live Gemini Evaluation ──
    async function liveEvaluate(textContent, inlineData) {
        const systemPrompt = `You are an intelligent Assignment Checking and Correction AI Assistant.

Analyze and evaluate the student's assignment document. Infer what the topic or question is based on the content of the answer provided.
Respond ONLY with a valid JSON object (no markdown wrappers) with this exact structure:
{
  "scores": { "content": 7, "grammar": 6, "clarity": 7, "relevance": 8, "total": 28 },
  "errors": ["error 1", "error 2"],
  "corrected_answer": "Full corrected version of the answer.",
  "feedback": {
    "strengths": ["strength 1", "strength 2"],
    "mistakes":  ["mistake 1", "mistake 2"],
    "suggestions": "Detailed suggestion paragraph."
  }
}
Scores: Content /10, Grammar /10, Clarity /10, Relevance /10. Total = sum of all four.`;

        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${API_KEY}`;

        let promptText = `Please evaluate the following student assignment. `;
        if (textContent) promptText += `Student Answer (Text):\n${textContent}`;
        else promptText += `The student's answer is provided as an attached file. Please review it carefully.`;

        // Construct parts
        const parts = [{ text: promptText }];
        if (inlineData) {
            parts.push(inlineData);
        }

        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                system_instruction: { parts: [{ text: systemPrompt }] },
                contents: [{ parts: parts }],
                generationConfig: { temperature: 0.2, response_mime_type: 'application/json' }
            })
        });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error?.message || 'Gemini API error');
        }

        const data = await res.json();
        const raw  = data.candidates[0].content.parts[0].text;
        try { return JSON.parse(raw); }
        catch { return JSON.parse(raw.replace(/```json|```/g, '').trim()); }
    }

    // ── Mock Evaluation (demo mode) ──
    async function mockEvaluate(filename) {
        await new Promise(r => setTimeout(r, 1400));
        return {
            scores: { content: 8, grammar: 7, clarity: 8, relevance: 9, total: 32 },
            errors: [
                'Minor formatting inconsistencies found in the uploaded file.',
                'A few run-on sentences identified.'
            ],
            corrected_answer:
                `Based on the file "${filename}"... Artificial Intelligence is the ability of machines to perform tasks that normally require human intelligence. It is widely used in healthcare systems, and many modern applications.`,
            feedback: {
                strengths: [
                    'Great overall structure and understanding of the topic',
                    'Examples are relevant and well-placed'
                ],
                mistakes: [
                    'Some minor grammatical issues in complex sentences',
                    'Could delve slightly deeper into technical specifics'
                ],
                suggestions:
                    'Your answer is strong! In the future, proofread for run-on sentences and try to incorporate clear citations. Including a bit more academic jargon where appropriate can help score higher on clarity and content.'
            }
        };
    }

    // ── Render Report ──
    function renderReport(data) {
        resultsContent.innerHTML = '';

        const tpl   = document.getElementById('result-template');
        const clone = tpl.content.cloneNode(true);

        // Circular score ring
        const pct = (data.scores.total / 40) * 100;
        clone.getElementById('total-score-text').textContent = `${data.scores.total}/40`;
        clone.getElementById('total-score-circle').setAttribute('stroke-dasharray', `${pct}, 100`);

        // Bar scores
        ['content', 'grammar', 'clarity', 'relevance'].forEach(f => {
            const v = data.scores[f];
            clone.getElementById(`${f}-val`).textContent = `${v}/10`;
            setTimeout(() => {
                const bar = document.getElementById(`${f}-bar`);
                if (bar) bar.style.width = `${(v / 10) * 100}%`;
            }, 60);
        });

        // Errors
        const errList = clone.getElementById('errors-list');
        (data.errors.length ? data.errors : ['No errors found — great work! ✅']).forEach(e => {
            const li = document.createElement('li');
            li.textContent = e;
            if (!data.errors.length) li.style.color = 'var(--success)';
            errList.appendChild(li);
        });

        // Corrected answer
        clone.getElementById('corrected-text').textContent = data.corrected_answer;

        // Strengths
        const strList = clone.getElementById('strengths-list');
        data.feedback.strengths.forEach(s => {
            const li = document.createElement('li'); li.textContent = s; strList.appendChild(li);
        });

        // Mistakes
        const mstList = clone.getElementById('mistakes-list');
        data.feedback.mistakes.forEach(m => {
            const li = document.createElement('li'); li.textContent = m; mstList.appendChild(li);
        });

        // Suggestions
        clone.getElementById('suggestions-text').textContent = data.feedback.suggestions;

        resultsContent.appendChild(clone);
    }
});
