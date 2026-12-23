import { readFileSync } from 'fs';
import { join } from 'path';

const form = readFileSync(
  join(process.cwd(), 'app/business/forgot-password/components/forgot-password-form.tsx'),
  'utf8'
);

/**
 * The API answers 200 for an address nobody registered, so that it does not reveal who has
 * an account. The page must not turn that answer into a promise that an email was sent.
 */
describe('business forgot password message', () => {
  it('never claims an email was sent', () => {
    expect(form).not.toMatch(/Check your email for the password reset link|Reset link sent again/);
  });

  it('says the same conditional thing for the first request and for a resend', () => {
    expect(form).toContain('If this email is registered to a business account');
    expect(form.match(/setMessage\(RESET_REQUESTED_MESSAGE\)/g)).toHaveLength(2);
  });
});
