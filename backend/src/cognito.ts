import { AdminDeleteUserCommand, CognitoIdentityProviderClient, ListUsersCommand, UserNotFoundException } from '@aws-sdk/client-cognito-identity-provider';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import type { IdentityProvider } from './auth.ts';

/** Amazon Cognito. Each community has its own user pool. */
export function cognito(userPoolId: string, clientIds: string[]): IdentityProvider {
  const verifier = CognitoJwtVerifier.create({ userPoolId, clientId: clientIds, tokenUse: 'access' });
  const client = new CognitoIdentityProviderClient({});
  return {
    async verify(token) {
      return (await verifier.verify(token)).sub;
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
