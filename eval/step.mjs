#!/usr/bin/env node
/**
 * Model side of the file bridge.
 *   node step.mjs <episode-dir>            print the pending request as a prompt
 *   node step.mjs <episode-dir> submit <n> <answer.json>   validate and submit the answer for request n
 */
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [dir, command, index, answerPath] = process.argv.slice(2)
const bridge = join(dir, 'bridge')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function pending() {
  if (!existsSync(bridge)) return undefined
  const metas = readdirSync(bridge).filter(name => /^req-\d+\.meta\.json$/.test(name))
    .map(name => JSON.parse(readFileSync(join(bridge, name), 'utf8')))
    .filter(meta => !existsSync(join(bridge, `resp-${meta.index}.json`)))
    .sort((a, b) => a.index - b.index)
  return metas[0]
}

if (command === 'submit') {
  const turn = JSON.parse(readFileSync(answerPath, 'utf8'))
  const calls = turn.tool_calls ?? []
  if (typeof (turn.text ?? '') !== 'string' || !Array.isArray(calls)) throw new Error('answer must be {"text": string, "tool_calls": [...]}')
  for (const call of calls) {
    if (typeof call.name !== 'string' || typeof call.arguments !== 'object' || call.arguments === null) throw new Error('each tool call needs "name" and an "arguments" object')
  }
  if ((turn.text ?? '').length === 0 && calls.length === 0) throw new Error('empty answer')
  const target = join(bridge, `resp-${index}.json`)
  if (existsSync(target)) throw new Error(`request ${index} was already answered`)
  writeFileSync(`${target}.tmp`, JSON.stringify(turn))
  renameSync(`${target}.tmp`, target)
  console.log(`submitted answer for request ${index}`)
} else {
  let meta
  for (let waited = 0; waited < 600; waited += 1) {
    if (existsSync(join(dir, 'bridge-done'))) { console.log('EPISODE DONE'); process.exit(0) }
    meta = pending()
    if (meta !== undefined) break
    await sleep(200)
  }
  if (meta === undefined) { console.log('NO PENDING REQUEST'); process.exit(0) }
  const request = readFileSync(join(bridge, `req-${meta.index}.txt`), 'utf8')
  const answer = join(bridge, `answer-${meta.index}.json`)
  const tail = meta.purpose === 'conversation'
    ? [
      'You are the language model driving an autonomous coding agent. Above is the exact request the agent harness sent you: the tools you can call and the conversation so far.',
      'Produce the single next assistant turn. Either call tools (one or more, executed in order) or, only when the task is completely finished, give the final answer as text with no tool calls.',
      'Work only from what the conversation above shows. You cannot run anything yourself except by returning tool calls for the harness to execute.',
      `Write your turn as JSON to ${answer} in this shape:`,
      '{"text": "<brief reasoning or the final answer>", "tool_calls": [{"name": "<tool name>", "arguments": { ... }}]}',
      '(omit "tool_calls" or leave it empty for a final answer). Then run:',
      `node ${process.argv[1]} ${dir} submit ${meta.index} ${answer}`,
    ]
    : [
      'Above is an auxiliary request the agent harness sent to its language model. The LAST message contains the instruction. Follow that instruction exactly and answer with text only.',
      `Write your answer as JSON to ${answer} in this shape: {"text": "<your full answer>"} . Then run:`,
      `node ${process.argv[1]} ${dir} submit ${meta.index} ${answer}`,
    ]
  console.log(`${request}\n\n===== YOUR JOB (request ${meta.index}, ${meta.purpose}) =====\n${tail.join('\n')}`)
}
