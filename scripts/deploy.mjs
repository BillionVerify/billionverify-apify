#!/usr/bin/env node
/**
 * Pushes the Actors to Apify and configures their runtime environment.
 *
 *   node scripts/deploy.mjs [email-checker]
 *
 * Reads APIFY_TOKEN and BILLIONVERIFY_API_KEY from .env. For each Actor it
 * runs `apify push`, stores BILLIONVERIFY_API_KEY as a secret environment
 * variable of the Actor version (plus FREE_PLAN_MAX_EMAILS_PER_RUN from
 * deploy.config.json when set), rebuilds so the variables take effect, then
 * applies the Store settings from deploy.config.json (categories, SEO texts,
 * default run options, pay-per-event pricing).
 * Secrets are never printed.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://api.apify.com/v2';
const ALL_ACTORS = ['email-checker'];

const env = loadEnv(join(root, '.env'));
const token = env.APIFY_TOKEN;
const serviceKey = env.BILLIONVERIFY_API_KEY;
if (!token) fail('APIFY_TOKEN is empty in .env');
if (!serviceKey) fail('BILLIONVERIFY_API_KEY is empty in .env');

const config = JSON.parse(readFileSync(join(root, 'deploy.config.json'), 'utf8'));
const actors = process.argv.slice(2).length ? process.argv.slice(2) : ALL_ACTORS;

const me = await api('GET', '/users/me');
console.log(`Apify account: ${me.username}`);

for (const name of actors) {
    if (!ALL_ACTORS.includes(name)) fail(`Unknown Actor "${name}"`);
    const actorDir = join(root, 'actors', name);
    const { version } = JSON.parse(readFileSync(join(actorDir, '.actor', 'actor.json'), 'utf8'));

    console.log(`\n== ${name}: apify push`);
    execFileSync('apify', ['push'], {
        cwd: actorDir,
        stdio: 'inherit',
        env: { ...process.env, APIFY_TOKEN: token, APIFY_CLI_DISABLE_TELEMETRY: '1' },
    });

    const actorId = `${me.username}~${name}`;
    const variables = [{ name: 'BILLIONVERIFY_API_KEY', value: serviceKey, isSecret: true }];
    const freeCap = config.actors?.[name]?.freePlanMaxEmailsPerRun;
    if (freeCap) variables.push({ name: 'FREE_PLAN_MAX_EMAILS_PER_RUN', value: String(freeCap), isSecret: false });

    console.log(`== ${name}: setting ${variables.map((v) => v.name).join(', ')} on version ${version}`);
    await api('PUT', `/acts/${actorId}/versions/${version}`, { envVars: variables });

    console.log(`== ${name}: rebuilding`);
    let build = await api('POST', `/acts/${actorId}/builds?version=${encodeURIComponent(version)}&tag=latest&waitForFinish=60`);
    while (!['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(build.status)) {
        build = await api('GET', `/actor-builds/${build.id}?waitForFinish=60`);
    }
    if (build.status !== 'SUCCEEDED') fail(`Build ${build.id} ended as ${build.status}`);
    console.log(`== ${name}: build ${build.buildNumber} succeeded`);

    const store = config.actors?.[name]?.store;
    if (store) {
        const { pricingInfos: wanted, ...settings } = store;
        const update = { ...settings };
        if (wanted?.length) {
            // Apify keeps the pricing history: a change must resend every
            // existing record and append the new one. Unchanged prices are not sent.
            const { pricingInfos: existing = [] } = (await api('GET', `/acts/${actorId}`)) ?? {};
            const target = wanted[wanted.length - 1];
            if (!existing?.length || pricingKey(existing[existing.length - 1]) !== pricingKey(target)) {
                update.pricingInfos = [...(existing ?? []), target];
            }
        }
        console.log(`== ${name}: applying Store settings (${Object.keys(update).join(', ')})`);
        await api('PUT', `/acts/${actorId}`, update);
    }
}

/** Compares what users pay: event names, prices, primary event and minimum max charge. */
function pricingKey(info) {
    const events = info?.pricingPerEvent?.actorChargeEvents ?? {};
    const prices = Object.keys(events)
        .sort()
        .map((event) => [event, events[event].eventPriceUsd ?? events[event].eventTieredPricingUsd ?? null, Boolean(events[event].isPrimaryEvent)]);
    return JSON.stringify([info?.pricingModel, prices, info?.minimalMaxTotalChargeUsd ?? null]);
}

async function api(method, path, body) {
    const response = await fetch(`${API}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) fail(`${method} ${path.split('?')[0]} failed: HTTP ${response.status} ${redact(payload?.error?.message ?? '')}`);
    return payload.data;
}

/** API error messages can echo the request body; never let a secret reach the console. */
function redact(text) {
    let out = String(text);
    for (const secret of [token, serviceKey]) if (secret) out = out.split(secret).join('***');
    return out;
}

function loadEnv(file) {
    const values = {};
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
        const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
        if (match) values[match[1]] = match[2].replace(/^["']|["']$/g, '');
    }
    return values;
}

function fail(message) {
    console.error(`deploy: ${message}`);
    process.exit(1);
}
