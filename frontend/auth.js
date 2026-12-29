(() => {
  const SESSION_KEY = 'campuspulse-session';

  function readSession() {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    } catch {
      return null;
    }
  }

  function writeSession(session) {
    if (!session) localStorage.removeItem(SESSION_KEY);
    else localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }

  function friendlyCognito(data) {
    const type = data?.__type || data?.code || '';
    const message = data?.message || data?.Message || 'Authentication failed';
    if (type.includes('UsernameExistsException')) return 'An account with this email already exists';
    if (type.includes('UserNotConfirmedException')) return 'Confirm your email before signing in';
    if (type.includes('NotAuthorizedException')) return 'Email or password is incorrect';
    if (type.includes('CodeMismatchException')) return 'That verification code is incorrect';
    if (type.includes('ExpiredCodeException')) return 'That code has expired. Request a new one.';
    if (type.includes('InvalidPasswordException')) return message;
    if (type.includes('LimitExceededException')) return 'Too many attempts. Wait a minute and try again.';
    if (type.includes('UserNotFoundException')) return 'No account found for that email';
    return message;
  }

  async function cognito(config, target, payload) {
    const response = await fetch(`https://cognito-idp.${config.region}.amazonaws.com/`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-amz-json-1.1',
        'x-amz-target': `AWSCognitoIdentityProviderService.${target}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(friendlyCognito(data));
    return data;
  }

  async function local(path, body) {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Authentication failed');
    return data;
  }

  function sessionFromCognito(result, email) {
    const auth = result.AuthenticationResult;
    return {
      email,
      idToken: auth.IdToken,
      accessToken: auth.AccessToken,
      refreshToken: auth.RefreshToken || readSession()?.refreshToken,
      expiresAt: Date.now() + Number(auth.ExpiresIn || 3600) * 1000,
    };
  }

  window.CampusAuth = {
    readSession,
    writeSession,
    async signup(config, form) {
      if (config.authMode === 'local') return local('/api/auth/signup', form);
      await cognito(config, 'SignUp', {
        ClientId: config.userPoolClientId,
        Username: form.email,
        Password: form.password,
        UserAttributes: [
          { Name: 'email', Value: form.email },
          { Name: 'name', Value: form.name },
          { Name: 'custom:hostel', Value: form.hostel },
          { Name: 'custom:year', Value: form.year },
        ],
      });
      return { email: form.email, needsConfirmation: true, message: 'Enter the verification code sent to your email.' };
    },
    async confirm(config, email, code) {
      if (config.authMode === 'local') return local('/api/auth/confirm', { email, code });
      await cognito(config, 'ConfirmSignUp', {
        ClientId: config.userPoolClientId,
        Username: email,
        ConfirmationCode: code,
      });
      return { confirmed: true };
    },
    async login(config, email, password) {
      if (config.authMode === 'local') {
        const data = await local('/api/auth/login', { email, password });
        const session = {
          email,
          idToken: data.idToken,
          accessToken: data.accessToken,
          refreshToken: data.refreshToken,
          expiresAt: Date.now() + Number(data.expiresIn || 3600) * 1000,
        };
        writeSession(session);
        return session;
      }
      const result = await cognito(config, 'InitiateAuth', {
        AuthFlow: 'USER_PASSWORD_AUTH',
        ClientId: config.userPoolClientId,
        AuthParameters: { USERNAME: email, PASSWORD: password },
      });
      const session = sessionFromCognito(result, email);
      writeSession(session);
      return session;
    },
    async refresh(config) {
      const current = readSession();
      if (!current?.refreshToken) throw new Error('Session expired. Sign in again.');
      if (config.authMode === 'local') {
        const data = await local('/api/auth/refresh', { refreshToken: current.refreshToken });
        const session = {
          email: current.email,
          idToken: data.idToken,
          accessToken: data.accessToken,
          refreshToken: data.refreshToken,
          expiresAt: Date.now() + Number(data.expiresIn || 3600) * 1000,
        };
        writeSession(session);
        return session;
      }
      const result = await cognito(config, 'InitiateAuth', {
        AuthFlow: 'REFRESH_TOKEN_AUTH',
        ClientId: config.userPoolClientId,
        AuthParameters: { REFRESH_TOKEN: current.refreshToken },
      });
      const session = sessionFromCognito(result, current.email);
      writeSession(session);
      return session;
    },
    async forgot(config, email) {
      if (config.authMode === 'local') return local('/api/auth/forgot', { email });
      await cognito(config, 'ForgotPassword', {
        ClientId: config.userPoolClientId,
        Username: email,
      });
      return { message: 'Enter the reset code sent to your email.' };
    },
    async reset(config, email, code, password) {
      if (config.authMode === 'local') return local('/api/auth/reset', { email, code, password });
      await cognito(config, 'ConfirmForgotPassword', {
        ClientId: config.userPoolClientId,
        Username: email,
        ConfirmationCode: code,
        Password: password,
      });
      return { reset: true };
    },
    logout() {
      writeSession(null);
    },
  };
})();
