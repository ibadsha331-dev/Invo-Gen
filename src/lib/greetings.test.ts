import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDashboardGreeting,
  buildLandingGreeting,
  extractFirstName,
  getTimeBasedGreeting,
} from './greetings';

describe('greetings helpers', () => {
  it('extracts clean first names and ignores generic placeholder names', () => {
    assert.equal(extractFirstName('alexandra Chen', 'alex@studio.io'), 'Alexandra');
    assert.equal(extractFirstName('Freelancer', 'maya.kapoor@acme.co'), 'Maya');
    assert.equal(extractFirstName('Beyond Motion Demo', 'demo@invogen.local'), null);
    assert.equal(extractFirstName('', '1234@example.com'), null);
  });

  it('computes morning, afternoon, and evening greetings by hour', () => {
    assert.equal(getTimeBasedGreeting(new Date('2026-06-01T08:30:00')), 'Good morning');
    assert.equal(getTimeBasedGreeting(new Date('2026-06-01T14:15:00')), 'Good afternoon');
    assert.equal(getTimeBasedGreeting(new Date('2026-06-01T19:45:00')), 'Good evening');
  });

  it('builds personalized dashboard greetings for returning, new, and demo users', () => {
    const returning = buildDashboardGreeting({
      authMode: 'cloud',
      isNewUser: false,
      displayName: 'Rohan Sharma',
      email: 'rohan@studio.in',
      now: new Date('2026-06-01T09:00:00'),
    });
    assert.equal(returning.headline, 'Good morning, Rohan!');

    const firstTime = buildDashboardGreeting({
      authMode: 'cloud',
      isNewUser: true,
      displayName: 'Priya Nair',
      email: 'priya@studio.in',
    });
    assert.equal(firstTime.headline, 'Welcome to INVO GEN, Priya!');

    const demo = buildDashboardGreeting({
      authMode: 'sandbox',
      displayName: 'Beyond Motion Demo',
      now: new Date('2026-06-01T15:00:00'),
    });
    assert.equal(demo.headline, 'Good afternoon — Demo workspace');
  });

  it('builds returning-user landing hero greetings with fallback', () => {
    const named = buildLandingGreeting({
      displayName: 'Elena Vance',
      email: 'elena@vance.design',
      isNewUser: false,
    });
    assert.equal(named.title, 'Welcome back, Elena!');
    assert.equal(named.subtitle, 'Ready to pick up where you left off?');

    const unnamed = buildLandingGreeting({
      displayName: 'User',
      email: '99@anon.local',
      isNewUser: true,
    });
    assert.equal(unnamed.title, 'Welcome back!');
    assert.equal(unnamed.subtitle, 'Your workspace is set up and ready to start invoicing.');
  });
});
