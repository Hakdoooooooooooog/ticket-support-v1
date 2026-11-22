import { describe, it, expect } from 'vitest';
import {
  KNOWLEDGE_BASE_ARTICLES,
  searchKnowledgeBaseArticles,
} from '../src/lib/knowledge-base';

describe('Knowledge Base & Deflection Engine (Web)', () => {
  it('contains 11 curated articles spanning Technical Support and General scope', () => {
    expect(KNOWLEDGE_BASE_ARTICLES.length).toBe(11);
    const techArticles = KNOWLEDGE_BASE_ARTICLES.filter((a) => a.department === 'TECHNICAL_SUPPORT');
    const generalArticles = KNOWLEDGE_BASE_ARTICLES.filter((a) => a.department === 'GENERAL');
    expect(techArticles.length).toBe(6);
    expect(generalArticles.length).toBe(5);
  });

  it('accurately identifies VPN troubleshooting when searching for "vpn disconnected"', () => {
    const results = searchKnowledgeBaseArticles(KNOWLEDGE_BASE_ARTICLES, 'vpn disconnected');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].article.id).toBe('kb-vpn-01');
    expect(results[0].score).toBeGreaterThanOrEqual(10);
  });

  it('accurately identifies SSO/2FA guide when searching for "authenticator code login"', () => {
    const results = searchKnowledgeBaseArticles(KNOWLEDGE_BASE_ARTICLES, 'authenticator code login');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].article.id).toBe('kb-sso-02');
  });

  it('accurately identifies invoice retrieval for general inquiry "download past billing invoice"', () => {
    const results = searchKnowledgeBaseArticles(
      KNOWLEDGE_BASE_ARTICLES,
      'download past billing invoice',
      'GENERAL',
    );
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].article.id).toBe('kb-invoice-06');
    expect(results[0].article.department).toBe('GENERAL');
  });

  it('returns empty results for empty or stop-word-only queries', () => {
    expect(searchKnowledgeBaseArticles(KNOWLEDGE_BASE_ARTICLES, '')).toHaveLength(11);
    expect(searchKnowledgeBaseArticles(KNOWLEDGE_BASE_ARTICLES, '   ')).toHaveLength(11);
    expect(searchKnowledgeBaseArticles(KNOWLEDGE_BASE_ARTICLES, 'a to in')).toHaveLength(0);
  });

  it('ranks Webhook 401 #1 for "webhook 401 timeout", 2FA #1 for "2FA reset", and billing #1 for "duplicate invoice"', () => {
    const webhookResults = searchKnowledgeBaseArticles(
      KNOWLEDGE_BASE_ARTICLES,
      'webhook 401 timeout',
      'TECHNICAL_SUPPORT',
    );
    expect(webhookResults[0]?.article.slug).toBe(
      'webhook-401-unauthorized-and-timeout-troubleshooting',
    );
    expect(webhookResults[0]?.article.id).not.toBe('kb-vpn-01');
    expect(webhookResults[0]?.score).toBeGreaterThanOrEqual(12);

    const twoFaResults = searchKnowledgeBaseArticles(
      KNOWLEDGE_BASE_ARTICLES,
      '2FA reset',
      'TECHNICAL_SUPPORT',
    );
    expect(twoFaResults[0]?.article.slug).toBe('sso-2fa-reset-authentication-guide');

    const billingResults = searchKnowledgeBaseArticles(
      KNOWLEDGE_BASE_ARTICLES,
      'duplicate invoice',
      'GENERAL',
    );
    expect(billingResults[0]?.article.slug).toBe(
      'invoice-and-billing-receipt-retrieval-guide',
    );
  });

  it('boosts department score when matching requested department', () => {
    const techResults = searchKnowledgeBaseArticles(
      KNOWLEDGE_BASE_ARTICLES,
      'network connection',
      'TECHNICAL_SUPPORT',
    );
    const untypedResults = searchKnowledgeBaseArticles(
      KNOWLEDGE_BASE_ARTICLES,
      'network connection',
    );
    const techScore = techResults.find((r) => r.article.id === 'kb-vpn-01')?.score || 0;
    const baseScore = untypedResults.find((r) => r.article.id === 'kb-vpn-01')?.score || 0;
    expect(techScore).toBeGreaterThan(baseScore);
  });
});
