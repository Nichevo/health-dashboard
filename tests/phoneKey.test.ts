import { describe, expect, it } from 'vitest';
import { connectLink, tidyHalf } from '../src/data/phoneKey';

// The key that the Android app gets into your own database with. Made up.

describe('the key of your phone, on its way there', () => {
  it('is what Cloudflare has you copy, without the name in front', () => {
    expect(['CF-Access-Client-Id: made-up.access', ' cf-access-client-secret:made-up ', 'made-up.access\n'].map(tidyHalf)).toEqual(['made-up.access', 'made-up', 'made-up.access']);
  });

  it('goes to the Android app only, with where to find the dashboard', () => {
    const link = connectLink('health.example.com:8080', 'a sheet&more', { id: 'made-up.access', secret: 'x+y' });
    expect(link).toBe('intent://connect?host=health.example.com%3A8080&sheet=a%20sheet%26more&id=made-up.access&secret=x%2By#Intent;scheme=healthdash;package=app.healthdash;end');
    expect(connectLink('health.example.com', 'made-up', null)).toBe('intent://connect?host=health.example.com&sheet=made-up#Intent;scheme=healthdash;package=app.healthdash;end');
  });
});
