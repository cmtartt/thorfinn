import {
  AdminDeleteUserCommand, CognitoIdentityProviderClient, InitiateAuthCommand, ListUsersCommand, NotAuthorizedException, RevokeTokenCommand, UserNotFoundException,
} from '@aws-sdk/client-cognito-identity-provider';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import type { IdentityProvider } from './auth.ts';

/** Amazon Cognito. Each community has its own user pool. `endpoint` is only for local tests. */
export function cognito(userPoolId: string, clientId: string, endpoint?: string): IdentityProvider {
  const region = userPoolId.split('_')[0]!;
  const verifier = CognitoJwtVerifier.create({ userPoolId, clientId, tokenUse: 'access' });
  let ready: Promise<unknown> | undefined;
  const testKeys = () => (ready ??= fetch(`${endpoint}/${userPoolId}/.well-known/jwks.json`).then(async (r) => verifier.cacheJwks(await r.json() as Parameters<typeof verifier.cacheJwks>[0])));
  const client = new CognitoIdentityProviderClient({ region, ...(endpoint ? { endpoint } : {}) });
  return {
    async verify(token) {
      if (endpoint) await testKeys();
      return (await verifier.verify(token)).sub;
    },
    async refresh(refreshToken) {
      try {
        const { AuthenticationResult: r } = await client.send(new InitiateAuthCommand({ AuthFlow: 'REFRESH_TOKEN_AUTH', ClientId: clientId, AuthParameters: { REFRESH_TOKEN: refreshToken } }));
        return r?.AccessToken ?? null;
      } catch (error) {
        if (error instanceof NotAuthorizedException) return null; // expired, revoked or made up
        throw error;
      }
    },
    async revoke(refreshToken) {
      await client.send(new RevokeTokenCommand({ ClientId: clientId, Token: refreshToken }));
    },
    async deleteIdentity(sub) {
      if (!/^[0-9a-f-]{36}$/i.test(sub)) throw new Error('unexpected Cognito ID');
      const found = await client.send(new ListUsersCommand({ UserPoolId: userPoolId, Filter: `sub = "${sub}"`, Limit: 1 }));
      const username = found.Users?.[0]?.Username;
      if (!username) return;
      try {
        await client.send(new AdminDeleteUserCommand({ UserPoolId: userPoolId, Username: username }));
      } catch (error) {
        if (!(error instanceof UserNotFoundException)) throw error;
      }
    },
  };
}
