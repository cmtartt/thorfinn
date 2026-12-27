// Talks to Amazon Cognito directly, so passwords never pass through our own server.
import { ApiFailure, startSession } from './api.ts';

const clientId = process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID;
const endpoint = process.env.EXPO_PUBLIC_COGNITO_ENDPOINT || `https://cognito-idp.${process.env.EXPO_PUBLIC_COGNITO_REGION}.amazonaws.com`;
export const REAL_SIGN_IN = !!clientId;

const codes: Record<string, string> = {
  NotAuthorizedException: 'wrong_login', UserNotFoundException: 'wrong_login', UserNotConfirmedException: 'wrong_login', PasswordResetRequiredException: 'wrong_login',
  CodeMismatchException: 'bad_code', ExpiredCodeException: 'bad_code', InvalidPasswordException: 'weak_password', AliasExistsException: 'email_taken',
  LimitExceededException: 'too_many_requests', TooManyRequestsException: 'too_many_requests', TooManyFailedAttemptsException: 'too_many_requests', InvalidParameterException: 'invalid_input',
};
async function call<T = unknown>(action: string, body: object): Promise<T> {
  const res = await fetch(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': `AWSCognitoIdentityProviderService.${action}` }, body: JSON.stringify({ ClientId: clientId, ...body }),
  }).catch(() => { throw new ApiFailure('offline'); });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data as T;
  throw new ApiFailure(codes[String(data.__type ?? '').split('#').pop()!] ?? 'generic');
}

export const cleanEmail = (email: string) => email.trim().toLowerCase();

export async function signIn(email: string, password: string): Promise<void> {
  const { AuthenticationResult: r } = await call<{ AuthenticationResult?: { AccessToken: string; RefreshToken: string } }>('InitiateAuth', { AuthFlow: 'USER_PASSWORD_AUTH', AuthParameters: { USERNAME: cleanEmail(email), PASSWORD: password } });
  if (!r) throw new ApiFailure('generic'); // Cognito wants an extra step this app doesn't offer
  await startSession(r.AccessToken, r.RefreshToken);
}
/**
 * Starts a sign-up under a random username, with the email attached. That way Cognito never says
 * whether an email already has an account; only the person who receives the code finds out.
 */
export async function signUp(email: string, password: string): Promise<string> {
  const username = crypto.randomUUID();
  await call('SignUp', { Username: username, Password: password, UserAttributes: [{ Name: 'email', Value: cleanEmail(email) }] });
  return username;
}
export const confirmSignUp = (username: string, code: string) => call('ConfirmSignUp', { Username: username, ConfirmationCode: code.trim() });
export const resendCode = (username: string) => call('ResendConfirmationCode', { Username: username });
export const forgotPassword = (email: string) => call('ForgotPassword', { Username: cleanEmail(email) });
export const resetPassword = (email: string, code: string, password: string) => call('ConfirmForgotPassword', { Username: cleanEmail(email), ConfirmationCode: code.trim(), Password: password });
