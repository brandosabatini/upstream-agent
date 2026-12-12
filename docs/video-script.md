# Demo video: narration script (Brando's own voice)

The rules ask for the entrant explaining the project in their own voice (no AI or TTS
narration), under 2 minutes, with no copyrighted music. Record this over
`upstream-demo-final.mp4` (1:35). Times match the on-screen captions. About 230 words, a
calm pace of ~150 words per minute. Words in [brackets] are what is on screen.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00 | [Title card] | "Hi, I'm Brando. I'm an infrastructure engineer at CERN, and this is Upstream." |
| 0:05 | [Hero: Is your AI provider down, or is it you?] | "Every agentic website runs on someone else's model and someone else's host. When a call fails, the visitor sees an error, and nobody knows whether to wait, switch provider or fix their key." |
| 0:11 | [Status board] | "Upstream reads the providers' own public status pages, live, in your browser. Right now you can see a real incident on one host." |
| 0:21 | [Live or snapshot, and when] | "Every card says whether it is live or from the snapshot my CI saves every fifteen minutes, and when. That's control-room habit: never show a status without its age." |
| 0:27 | [Who broke it? 529 Overloaded] | "Paste a failed call. Code, not AI, decides the verdict from the status code, the error words and the provider's live status. A 529 while the provider is green is a short server error: retry once." |
| 0:36 | [401 Incorrect API key] | "A 401 is your key, not an outage. Eight verdicts, each pinned by a test." |
| 0:47 | [Ask Upstream, key settings] | "Ask Upstream is an agent network running in the browser on the Open Agentic Web runtime, on your own key." |
| 0:58 | [Agent calls website_diagnose_error] | "The agent calls the site's own action and reports the verdict as given. The model explains; it never decides." |
| 1:06 | [Developer view] | "Every step is traced: agent, tool, origin." |
| 1:15 | [Add Upstream to your agent site] | "And any agentic website can call Upstream with two lines. Its bridge shares three read-only actions with every origin, so your assistant can check before it blames the visitor." |
| 1:22 | [Public files] | "The manifest and network file are public and checked by the spec's own scripts in CI." |
| 1:27 | [End card] | "Code decides, the model explains. Try it at brandosabatini.github.io/upstream-agent. Thanks!" |

## How to record (5 minutes)

1. Play `upstream-demo-final.mp4` muted on one screen and read the script into your phone
   or laptop mic in one take. Redo any line freely; the gaps are generous.
2. Drop the video and your voice into any editor (CapCut, iMovie, Clipchamp, DaVinci
   Resolve, Shotcut) and line up the start. Or with ffmpeg:
   `ffmpeg -i upstream-demo-final.mp4 -i voice.m4a -map 0:v -map 1:a -c:v copy -c:a aac -shortest upstream-youtube.mp4`
3. Optional: a 3-second webcam shot of you at the start or end helps judges see it is you.
4. Upload to YouTube as **Public**, title "Upstream: is your AI provider down, or is it you? (Open Agentic Web Challenge)",
   and paste the link into Devpost's "Video demo link".

No music is needed. If you want some, use only a track you made or one with a licence
that allows it (for example YouTube Studio's Audio Library), at low volume.

## About the chat segment

Without a model key, the recorder replays the model's two replies and the video says so
in its bottom-left corner. The tool call still runs Upstream's real action on live status
data, and the answer quotes that result word for word. To record with a real model, add
the repository secret `UPSTREAM_DEMO_LLM_KEY` (your Otari key; optionally the variables
`UPSTREAM_DEMO_LLM_ROUTER` and `UPSTREAM_DEMO_LLM_MODEL`) and run *Actions → Record demo
media*. The note then disappears. Or record that segment yourself on the live site.
