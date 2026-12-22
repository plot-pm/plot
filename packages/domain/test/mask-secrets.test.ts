import { describe, expect, it } from 'vitest';

import { maskSecrets } from '../src/rules/mask-secrets.ts';

describe('maskSecrets', () => {
  it('masks each GitHub token form', () => {
    for (const prefix of ['ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_', 'github_pat_']) {
      expect(maskSecrets(`refused ${prefix}AbC123_def456 here`)).toBe('refused *** here');
    }
  });

  it('masks an Atlassian API token', () => {
    expect(maskSecrets('token ATATT3xFfGF0aB-cD_eF=12345 rejected')).toBe('token *** rejected');
  });

  it('masks the secret of a URL credential and keeps the user', () => {
    expect(maskSecrets('fatal: https://jan:s3cr3t@github.com/o/r.git')).toBe('fatal: https://jan:***@github.com/o/r.git');
    expect(maskSecrets('https://x-token-auth:abcDEF123@bitbucket.org/o/r.git')).toBe('https://x-token-auth:***@bitbucket.org/o/r.git');
  });

  it('masks the value after Authorization:, Bearer, Authorization: token and Authorization: Basic, and keeps the scheme word', () => {
    expect(maskSecrets('Authorization: token abc123 sent')).toBe('Authorization: token *** sent');
    expect(maskSecrets('Authorization: Bearer abc123 sent')).toBe('Authorization: Bearer *** sent');
    expect(maskSecrets('Authorization: abc123 sent')).toBe('Authorization: *** sent');
    expect(maskSecrets('Authorization: Basic dXNlcjpBVEFUVC4uLg== sent')).toBe('Authorization: Basic *** sent');
    expect(maskSecrets('sent Bearer abc123')).toBe('sent Bearer ***');
  });

  it("keeps the words of the GitHub connector's auth refusals", () => {
    const refused = 'GitHub refused the token from gh auth token (HTTP 401: Bad credentials); run gh auth login --hostname github.com';
    const none =
      'no GitHub token: GH_TOKEN and GITHUB_TOKEN are unset and gh auth token --hostname github.com answered none; run gh auth login --hostname github.com';
    expect(maskSecrets(refused)).toBe(refused);
    expect(maskSecrets(none)).toBe(none);
  });

  it('leaves a text with no credential unchanged', () => {
    expect(maskSecrets('HTTP 502: Bad Gateway (pr list)')).toBe('HTTP 502: Bad Gateway (pr list)');
  });
});
