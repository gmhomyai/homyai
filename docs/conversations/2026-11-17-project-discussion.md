# Conversation summary — 2026-11-17

> This is a curated summary of the conversation available to ChatGPT, not a verbatim transcript. Do not assume omitted messages never happened.

## Goal: web multiplayer game
User wants to create an online multiplayer game playable with friends in a browser, starting lean and keeping server costs low.

## Server sizing discussion
Assistant explained that concurrent users, simulation complexity, networking and database load determine server requirements more than total registered accounts. A rough starting proposal for a simple 2D multiplayer prototype was 2 vCPU and 4 GB RAM, subject to load testing; this was not a finalized hosting decision.

## Warcraft III custom maps as inspiration
User asked about the original DotA mod and other Warcraft III custom maps. Ideas discussed:
- Legion TD: wave defense and competitive sends
- Hero Line Wars: hero combat and sending waves
- Vampirism: asymmetric survivor/hunter
- Footmen Frenzy: armies and heroes
- Troll and Elves: base building and hunting
- X Hero Siege: co-op wave defense

No game concept has been selected yet. Build original artwork, names and maps; do not copy proprietary assets.

## Collaboration across AI tools
User has OpenCode and wants to move development there while retaining context for ChatGPT and other assistants. Agreed approach: repository documents as shared source of truth. ChatGPT helps plan; OpenCode can implement; every AI should read AGENTS.md and docs, then update project status and decisions after meaningful work.

## GitHub setup
User created repository gmhomyai/homyai. It was initially public; user changed it to private, which ChatGPT verified via the connected GitHub integration. ChatGPT then initialized README.md, AGENTS.md, docs/PROJECT_STATUS.md, docs/DECISIONS.md, docs/GAME_IDEAS.md, docs/ROADMAP.md, docs/CHANGELOG.md and .gitignore. This is a planning handoff, not a working game.

## Current user request
User asks whether conversation history can be saved too. This summary is the first saved conversation note. ChatGPT cannot automatically sync all future chat messages to GitHub; future sessions need explicit synchronization or an automated workflow built separately.

## Next steps
1. Clone repository locally and open with OpenCode.
2. Ask OpenCode to read AGENTS.md and docs before writing code.
3. Choose first game concept and MVP constraints.
4. Keep conversation summaries, status and decisions current.
