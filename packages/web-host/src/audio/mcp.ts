import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { toolSchemas, mediaSchemas } from './types.ts';

const server = new McpServer({ name: 'aionui-audio', version: '1.0.0' });
async function gateway(route: string, name: string, args: Record<string, unknown>, signal: AbortSignal) {
  const baseUrl = process.env.AIONUI_AUDIO_GATEWAY;
  const capability = process.env.AIONUI_AUDIO_CAPABILITY;
  const token = process.env.AIONUI_RUNTIME_TOKEN;
  if (!baseUrl || !capability || !token) throw new Error('AUDIO_UNAVAILABLE');
  return fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-aionui-audio-capability': capability,
      'x-aionui-runtime-token': token,
    },
    body: JSON.stringify({ name, arguments: args }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
  });
}
const shared =
  'Use action=start (default) to create a background task, then action=wait with task_id until completed; each wait is at most 50 seconds. status reads a task; cancel stops it. A wait ending does not cancel work. Never repeat start because a wait timed out. Label partial analysis/transcription as an unverified draft with its failed ranges; never describe an unfinished or unverified edit as a finished recording. AUDIO_CONTENT_FILTERED means the provider declined a range: do not automatically retry or switch models; preserve original audio and offer manual range replacement in the editor. Completed files are workspace-relative: deliver each with a FileCard. Transcription uses GPT-6.3 Astra through the signed-in Codex account. AUDIO_CODEX_LOGIN_REQUIRED means sign into Codex. AUDIO_MODEL_UNSUPPORTED means check the active Codex CLI and account. Never switch providers. Parent Stop cancels active tasks. ';
const descriptions = {
  transcribe_audio:
    shared +
    'Use whenever an audio recording needs transcription, captions or subtitles. audio_path must be a file in the current task workspace. Use listen_audio instead for questions about sounds, pronunciation or tone. Default output is SRT with approximate sentence times, preserving Hong Kong Cantonese in Traditional Chinese. Respect an explicit user format (txt/vtt/json), language, or transcription instructions. Long recordings are segmented and merged automatically. Never promise precise word alignment. Never mention costs, tokens or billing to the user.',
  synthesize_speech:
    shared +
    'Use for a single narration, voice-over or text-to-speech file. Listening tests or exercises with several parts, speakers, pauses or repeats must use render_listening_track instead. Supply text OR a workspace-relative UTF-8 text_path. HiuMaan is a female Hong Kong Cantonese voice (default); WanLung is male. One voice per file. Edge TTS supports rate and volume as signed percentages (+0%, -20%) and pitch as signed Hz (+0Hz, +20Hz). Request subtitles=true to generate SRT directly from the same synthesis stream, without a transcription pass; boundary may be SentenceBoundary (default) or WordBoundary. Output is MP3; no API key is needed for synthesis. Do not translate or rewrite the supplied text unless requested.',
  render_listening_track:
    shared +
    'Use to build a listening test or listening exercise audio track. First write a workspace project file (e.g. listening/<slug>.listening.json) and pass it as project_path; edit that same file for every later change, then render again — unchanged speech is reused from cache. ' +
    'Project JSON: {"version":1,"title":string,"sourceAudio"?:original source path (preserve channels/sample rate/bitrate),"defaults"?:{"voice":"HiuMaan"|"WanLung","rate":"+0%","volume":"+0%","pitch":"+0Hz"},"lexicon"?:[{"match":string,"speak":string}],"sections":[{"id":string,"label"?:string,"plays"?:1-5 (default 1),"gapBetweenPlays"?:seconds (default 5),"gapAfter"?:seconds (default 3),"segments":[...]}]}. ' +
    'Segments (id unique across the project, letters/digits/_/-): {"id","type":"speech","text","speaker"?,"voice"?,"rate"?,"volume"?,"pitch"?} | {"id","type":"pause","seconds":0.1-600,"note"?} | {"id","type":"chime","preset"?:"start"|"end"} | {"id","type":"clip","path":workspace audio file,"start":seconds,"end":seconds,"note"?} to reuse part of an uploaded recording. ' +
    "lexicon fixes pronunciation: match is replaced by speak in TTS input only; subtitles and script keep the original wording. Follow the teacher's stated structure; there is no fixed exam template. " +
    'Outputs track.mp3, track.srt, script.txt, timeline.json and, when verify=true (default) and Codex audio is available, qa.json listing speech segments whose re-transcription differs from the script. Full verified renders also include review.json with timed mix findings and suggestions for omissions, pronunciation, pace, pauses, noise, edits and speaker consistency. qaIssues counts both reports. AUDIO_QA_INCOMPLETE indicates incomplete review. AUDIO_QA_SKIPPED means no transcription: the track is still valid. Treat QA as hints, not proof: tell the teacher which lines may be misread and suggest a lexicon entry or rewording; let the teacher decide. Deliver the project file with its own FileCard too: teachers open it in an editor to change lines, preview, re-render and mark QA readings as correct. Teachers may edit the project or render in that editor between turns, so re-read the project file before every change instead of rewriting it from memory. only_sections renders a preview of selected section ids. AUDIO_PROJECT_INVALID includes details naming the fields to fix. Never mention costs, tokens or billing to the user.',
  analyze_reference_audio:
    shared +
    'Use when the teacher uploads a previous or reference listening recording to reuse its structure or audio. audio_path must be a workspace audio file. Codex listens for speaker changes, questions, instructions, repeats, music, answer time and uncertain words. Offline drafts use silence detection (noise_db, merge_gap, section_gap). ' +
    'mode=speech (default when Codex audio is available) transcribes each region and drafts speech segments to re-synthesize; adjacent sections with complete, identical transcripts of at least 20 characters are collapsed into repeated plays (up to 5). Similar wording, short responses and original clips are not collapsed. mode=clip (default without Codex audio) keeps the original audio as clip segments, with transcript notes when available. Untranscribed regions and transcripts exceeding the project segment budget stay as clips. ' +
    'Returns projectPath pointing to audio/<task-id>/reference.listening.json, plus analysis.json and a snapshot of the reference recording. The bundle is published only on success and never overwrites another project. Clip paths refer to the snapshot. Speaker labels are suggestions. Speech segments use the default voice. For precise substitutions such as a year change, use mode=clip and guide the teacher to search, locate the words by listening again, preview and explicitly apply each replacement. Never replace a whole source clip just to change one phrase. Respect an already explicit editing instruction; only ask the teacher to resolve material uncertainty such as exact word boundaries. Deliver the project in a FileCard so the teacher can edit and preview clips. Timings and automatic structure are approximate. language and instructions pass to transcription (default Hong Kong Cantonese, Traditional Chinese). AUDIO_NO_SPEECH means nothing above the noise threshold was found. AUDIO_ANALYSIS_NO_TRANSCRIPT means no transcription; AUDIO_ANALYSIS_TRANSCRIPT_INCOMPLETE and AUDIO_ANALYSIS_CLIP_FALLBACK mean some original audio was kept. Never mention costs, tokens or billing to the user.',
};
const mediaDescriptions = {
  listen_audio:
    'Hear a recording or soundtrack directly for questions about speech, tone, pronunciation, music and background sounds. Use the workspace-relative path and start/duration in seconds (default 30, max 120). Returns native audio. Only describe ranges you actually heard. For full captions use transcribe_audio.',
  inspect_video:
    'Inspect a workspace video by path. metadata_only=true returns duration and streams. Otherwise sample 1-8 timestamped frames (default 4) with synchronized audio when present, start/duration in seconds (default 12, max 60). Use audio=false for silent inspection. Revisit shorter windows for detail. Do not claim unseen events.',
  extract_audio:
    'Create an audio-only MP3 from the first soundtrack of a workspace video by path. Returns a new workspace path. Deliver it with a FileCard or pass it to transcribe_audio or analyze_reference_audio. Original is unchanged.',
};
for (const name of Object.keys(mediaSchemas) as (keyof typeof mediaSchemas)[]) {
  server.registerTool(
    name,
    {
      description: mediaDescriptions[name],
      inputSchema: mediaSchemas[name].shape,
      annotations: { readOnlyHint: name !== 'extract_audio', destructiveHint: false, openWorldHint: false },
    },
    async (args: Record<string, unknown>, extra: { signal: AbortSignal }) => {
      try {
        const response = await gateway('/media', name, args, extra.signal);
        const result = (await response.json()) as {
          data: (
            | { type: 'text'; text: string }
            | { type: 'image'; data: string; mimeType: string }
            | { type: 'audio'; data: string; mimeType: string }
          )[];
          error?: { code: string };
        };
        if (response.ok) return { content: result.data };
        return { isError: true, content: [{ type: 'text' as const, text: result.error?.code ?? 'AUDIO_UNAVAILABLE' }] };
      } catch {
        return { isError: true, content: [{ type: 'text' as const, text: 'AUDIO_UNAVAILABLE' }] };
      }
    }
  );
}

for (const name of Object.keys(toolSchemas) as (keyof typeof toolSchemas)[]) {
  server.registerTool(
    name,
    {
      description:
        descriptions[name] +
        (name === 'analyze_reference_audio'
          ? ' For minimal edits such as changing an exam year while keeping all other content, use mode=clip: original pauses/backgrounds/repeats remain source clips. Set transcribe=false to create a fully local editable draft without contacting Codex. Transcripts are unverified, approximate navigation only; never use their word timing as an exact cut. The editor supports manual marked-range preview/apply with natural-duration Edge speech. Preserve sourceAudio and all complementary clip ranges. Do not regenerate the whole recording or claim all target words changed unless every location was verified.'
          : ''),
      inputSchema: toolSchemas[name].shape,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async (args: Record<string, unknown>, extra: { signal: AbortSignal }) => {
      try {
        const response = await gateway('/command', name, args, extra.signal);
        const result = (await response.json()) as { data?: unknown; error?: { code: string } };
        return {
          isError: !response.ok,
          content: [{ type: 'text' as const, text: JSON.stringify(response.ok ? result.data : result.error) }],
        };
      } catch {
        return { isError: true, content: [{ type: 'text' as const, text: 'AUDIO_UNAVAILABLE' }] };
      }
    }
  );
}
void server.connect(new StdioServerTransport()).catch(() => {
  process.stderr.write('AUDIO_MCP_UNAVAILABLE\n');
  process.exitCode = 1;
});
