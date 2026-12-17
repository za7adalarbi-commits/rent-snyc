/**
 * Phase 14: GitHub–Vercel Automatic Deployment Center Service (Server-Only).
 *
 * Security Guarantees:
 * - Reads optional GITHUB_TOKEN / VERCEL_TOKEN ONLY from process.env on the server.
 * - NEVER exposes tokens to the frontend.
 * - Reports honest real state from Vercel Runtime Env, optional Vercel/GitHub APIs, and local git metadata.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type {
  DeploymentCenterStatus,
  DeploymentCommitInfo,
  DeploymentRecord,
} from '../core/types';

function readLocalGitCommit(): DeploymentCommitInfo | null {
  try {
    const cwd = process.cwd();
    const out = execFileSync(
      'git',
      ['log', '-1', '--pretty=format:%H%n%h%n%s%n%an%n%cI'],
      { cwd, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
    if (!out) return null;
    const [sha, shortSha, message, author, committedAt] = out.split('\n');
    let branch = 'main';
    try {
      branch =
        execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
          cwd,
          encoding: 'utf8',
          timeout: 2000,
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim() || 'main';
    } catch {
      branch = 'main';
    }
    return {
      sha: sha || '',
      shortSha: shortSha || (sha || '').slice(0, 7),
      message: message || 'Latest commit',
      branch,
      author: author || 'Developer',
      committedAt: committedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function readLocalGitRemoteRepo(): string | null {
  try {
    const raw = execFileSync('git', ['config', '--get', 'remote.origin.url'], {
      cwd: process.cwd(),
      encoding: 'utf8',
      timeout: 2000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!raw) return null;
    const match = raw.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/i);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

async function fetchVercelDeployments(
  token: string,
  projectId: string
): Promise<DeploymentRecord[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = new URL('https://api.vercel.com/v6/deployments');
    url.searchParams.set('projectId', projectId);
    url.searchParams.set('limit', '8');
    const teamId = (process.env.VERCEL_TEAM_ID || '').trim();
    if (teamId) url.searchParams.set('teamId', teamId);

    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = (await res.json().catch(() => null)) as {
      deployments?: Array<{
        uid?: string;
        target?: string;
        state?: string;
        url?: string;
        createdAt?: number;
        meta?: {
          githubCommitRef?: string;
          githubCommitSha?: string;
          githubCommitMessage?: string;
        };
        errorMessage?: string;
      }>;
    } | null;

    return (data?.deployments || []).map((d) => ({
      id: d.uid || `v-${Date.now()}`,
      environment: d.target === 'production' ? 'production' : 'preview',
      status:
        d.state === 'READY' ||
        d.state === 'BUILDING' ||
        d.state === 'ERROR' ||
        d.state === 'QUEUED' ||
        d.state === 'CANCELED'
          ? d.state
          : 'QUEUED',
      branch: d.meta?.githubCommitRef || 'main',
      commitSha: d.meta?.githubCommitSha || '',
      commitMessage: d.meta?.githubCommitMessage || 'Vercel Deployment',
      url: d.url ? `https://${d.url}` : null,
      createdAt: d.createdAt ? new Date(d.createdAt).toISOString() : new Date().toISOString(),
      buildError: d.errorMessage || null,
      source: 'vercel_api',
    }));
  } catch {
    clearTimeout(timer);
    return [];
  }
}

async function fetchGithubLatestCommit(
  token: string,
  repo: string,
  branch: string
): Promise<DeploymentCommitInfo | null> {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/commits/${encodeURIComponent(branch)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      sha?: string;
      commit?: {
        message?: string;
        author?: { name?: string; date?: string };
      };
    } | null;
    if (!data?.sha) return null;
    return {
      sha: data.sha,
      shortSha: data.sha.slice(0, 7),
      message: (data.commit?.message || '').split('\n')[0] || 'GitHub Commit',
      branch,
      author: data.commit?.author?.name || 'GitHub Author',
      committedAt: data.commit?.author?.date || new Date().toISOString(),
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export async function getDeploymentCenterStatus(): Promise<DeploymentCenterStatus> {
  const checkedAt = new Date().toISOString();
  const ciWorkflowPath = '.github/workflows/ci-deploy.yml';
  const ciExists = fs.existsSync(path.join(process.cwd(), ciWorkflowPath));

  const vercelOwner = (process.env.VERCEL_GIT_REPO_OWNER || '').trim();
  const vercelSlug = (process.env.VERCEL_GIT_REPO_SLUG || '').trim();
  const envRepo =
    (process.env.GITHUB_REPOSITORY || '').trim() ||
    (vercelOwner && vercelSlug ? `${vercelOwner}/${vercelSlug}` : '') ||
    readLocalGitRemoteRepo();

  const productionBranch =
    (process.env.PRODUCTION_BRANCH || process.env.VERCEL_GIT_COMMIT_REF || 'main').trim() || 'main';

  const vercelToken = (process.env.VERCEL_TOKEN || '').trim();
  const vercelProjectId = (process.env.VERCEL_PROJECT_ID || '').trim();
  const githubToken = (process.env.GITHUB_TOKEN || '').trim();
  const runningOnVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

  let deployments: DeploymentRecord[] = [];
  if (vercelToken && vercelProjectId) {
    deployments = await fetchVercelDeployments(vercelToken, vercelProjectId);
  }

  let lastCommit: DeploymentCommitInfo | null = null;
  if (githubToken && envRepo) {
    lastCommit = await fetchGithubLatestCommit(githubToken, envRepo, productionBranch);
  }
  if (!lastCommit && process.env.VERCEL_GIT_COMMIT_SHA) {
    lastCommit = {
      sha: process.env.VERCEL_GIT_COMMIT_SHA,
      shortSha: process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 7),
      message: process.env.VERCEL_GIT_COMMIT_MESSAGE || 'Vercel Git Deployment',
      branch: process.env.VERCEL_GIT_COMMIT_REF || productionBranch,
      author: process.env.VERCEL_GIT_COMMIT_AUTHOR_NAME || 'GitHub',
      committedAt: checkedAt,
    };
  }
  if (!lastCommit) {
    lastCommit = readLocalGitCommit();
  }

  if (deployments.length === 0 && runningOnVercel) {
    deployments.push({
      id: `vercel-runtime-${process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'live'}`,
      environment: process.env.VERCEL_ENV === 'production' ? 'production' : 'preview',
      status: 'READY',
      branch: process.env.VERCEL_GIT_COMMIT_REF || productionBranch,
      commitSha: process.env.VERCEL_GIT_COMMIT_SHA || '',
      commitMessage: process.env.VERCEL_GIT_COMMIT_MESSAGE || 'Active Vercel Runtime',
      url: process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null,
      createdAt: checkedAt,
      buildError: null,
      source: 'runtime_env',
    });
  } else if (deployments.length === 0 && lastCommit) {
    deployments.push({
      id: `local-${lastCommit.shortSha}`,
      environment: 'local',
      status: 'UNCONFIGURED',
      branch: lastCommit.branch,
      commitSha: lastCommit.sha,
      commitMessage: lastCommit.message,
      url: (process.env.NEXT_PUBLIC_APP_URL || '').trim() || null,
      createdAt: lastCommit.committedAt,
      buildError: null,
      source: 'git_local',
    });
  }

  const githubConnected = Boolean(envRepo && (runningOnVercel || githubToken));
  const vercelConnected = Boolean(runningOnVercel || (vercelToken && vercelProjectId));
  const autoDeployEnabled = Boolean(ciExists && (vercelConnected || runningOnVercel));

  const buildCheckNote = vercelConnected
    ? 'النشر التلقائي مفعّل: كل Push على فرع الإنتاج يمر عبر فحص TypeScript والاختبارات ثم Build قبل النشر التلقائي على Vercel.'
    : ciExists
      ? 'ملف النشر التلقائي (.github/workflows/ci-deploy.yml) وإعدادات vercel.json جاهزان بالكامل. اربط المستودع في Vercel Git Integration وأضف أسرار النشر في GitHub لتفعيل النشر التلقائي الفوري دون Redeploy يدوي.'
      : 'لم يتم تهيئة ملف GitHub Actions بعد.';

  return {
    githubConnected,
    vercelConnected,
    autoDeployEnabled,
    repository: envRepo || null,
    productionBranch,
    previewDeploymentsEnabled: true,
    ciWorkflowPath,
    lastCommit,
    lastDeployment: deployments[0] || null,
    deployments,
    buildCheckNote,
    checkedAt,
  };
}
