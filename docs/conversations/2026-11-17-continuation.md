# Project conversation archive — 2026-11-17 (continued)

This is a **summary**, not a verbatim transcript. It records discussion through the decision to use two documentation layers. No credentials are included.

## Discussion
- User wants a browser-based multiplayer game to play with friends, drawing gameplay inspiration from Warcraft III custom maps.
- Discussed rough server sizing and game concepts: Legion TD, Hero Line Wars, Vampirism, Footmen Frenzy, Troll and Elves, X Hero Siege. No first game selected.
- Created private GitHub repository gmhomyai/homyai to share project context across ChatGPT, OpenCode and other AI assistants.
- User requested storing conversation history and decisions in the repository for continuity across assistants.
- Considered auto-saving every five minutes, but user explicitly **rejected** that. Save only when user issues “บันทึกโปรเจกต์”.
- Discussed token usage: reading documents costs model tokens; a short handoff reduces unnecessary context reading. User wants two layers: concise AI handoff and historical project/conversation archive for optional later reading.

## Decisions
1. Use a short AI handoff document for fast onboarding.
2. Preserve chronological historical summaries separately, accessible when more context is needed.
3. No periodic automatic backup; only save when explicitly requested.

## Open questions
First game mode, player count, MVP, technology stack, hosting, database, and actual backup/sync process for new chats.
