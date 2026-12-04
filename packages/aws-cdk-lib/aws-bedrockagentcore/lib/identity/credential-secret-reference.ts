/**
 *  Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
 *
 *  Licensed under the Apache License, Version 2.0 (the "License"). You may not use this file except in compliance
 *  with the License. A copy of the License is located at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 *  or in the 'license' file accompanying this file. This file is distributed on an 'AS IS' BASIS, WITHOUT WARRANTIES
 *  OR CONDITIONS OF ANY KIND, express or implied. See the License for the specific language governing permissions
 *  and limitations under the License.
 */

import type * as secretsmanager from '../../../aws-secretsmanager';

/**
 * A Secrets Manager secret you manage that holds a credential, such as an API key.
 */
export interface CredentialSecretReference {
  /**
   * The secret that stores the credential.
   */
  readonly secret: secretsmanager.ISecretRef;

  /**
   * The JSON key in the secret value that holds the credential.
   *
   * For example, `token` for a secret value of `{"token": "..."}`.
   */
  readonly jsonKey: string;
}
