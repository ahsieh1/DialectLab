import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { db } from '../database';
import { randomBytes, createHash } from 'crypto';
import { sendPasswordResetEmail } from '../utils/email';

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  throw new Error('JWT_SECRET is missing.');
}

interface AuthPayload extends JwtPayload {
  id: number;
  email: string;
  username: string;
}

interface AuthRequest extends Request {
  user?: AuthPayload;
}

// Middleware to verify JWT token
const authenticateToken = (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    res.status(401).json({ error: 'Access denied. No token provided.' });
    return;
  }

  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err || !decoded || typeof decoded === 'string') {
      res.status(403).json({ error: 'Invalid or expired token.' });
      return;
    }

    req.user = {
      id: Number(decoded.id),
      email: String(decoded.email || ''),
      username: String(decoded.username || ''),
    };
    next();
  });
};

// POST /api/users/signup
router.post('/signup', async (req: Request, res: Response) => {
  try {
    const { username, email, password } = req.body;

    if (!username || !email || !password) {
      res.status(400).json({ error: 'Username, email, and password are required.' });
      return;
    }

    const trimmedUsername = String(username).trim();
    const normalizedEmail = String(email).trim().toLowerCase();

    if (String(password).length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }

    // Check if email or username is already taken
    const existingUser = await db
      .selectFrom('users')
      .select(['id', 'email', 'username'])
      .where((eb) =>
        eb.or([
          eb('email', '=', normalizedEmail),
          eb('username', '=', trimmedUsername),
        ])
      )
      .executeTakeFirst();

    if (existingUser) {
      res.status(409).json({ error: 'A user with that email or username already exists.' });
      return;
    }

    const salt = await bcrypt.genSalt(10);
    const passHash = await bcrypt.hash(String(password), salt);

    const newUser = await db
      .insertInto('users')
      .values({
        username: trimmedUsername,
        email: normalizedEmail,
        pass_hash: passHash,
      })
      .returning(['id', 'username', 'email', 'created_at', 'last_active_at'])
      .executeTakeFirstOrThrow();

    const token = jwt.sign(
      { id: newUser.id, email: newUser.email, username: newUser.username },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.status(201).json({
      message: 'User created successfully',
      token,
      user: newUser,
    });
  } catch (error) {
    const pgError = error as { code?: string };
    if (pgError?.code === '23505') {
      res.status(409).json({ error: 'A user with that email or username already exists.' });
      return;
    }
    console.error('Signup error:', error);
    res.status(500).json({ error: 'Server error during signup' });
  }
});


// POST /api/users/login
router.post('/login', async (req: Request, res: Response) => {
  try {
    const { email, username, password } = req.body;

    const identifier = String(email ?? username ?? '').trim();

    if (!identifier || !password) {
      res.status(400).json({
        error: 'Username/email and password are required.',
      });
      return;
    }

    const normalizedEmail = identifier.toLowerCase();

    const user = await db
      .selectFrom('users')
      .selectAll()
      .where((eb) =>
        eb.or([
          eb('email', '=', normalizedEmail),
          eb('username', '=', identifier),
        ])
      )
      .executeTakeFirst();
      console.log('Forgot password request received');
      console.log('Matching account found:', Boolean(user));

    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const validPassword = await bcrypt.compare(
      String(password),
      user.pass_hash
    );

    if (!validPassword) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const now = new Date().toISOString();

    await db
      .updateTable('users')
      .set({ last_active_at: now })
      .where('id', '=', user.id)
      .execute();

    const token = jwt.sign(
      { id: user.id, email: user.email, username: user.username },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.status(200).json({
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        created_at: user.created_at,
        last_active_at: now,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Server error during login' });
  }
});

// GET /api/users/profile
router.get('/profile', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const userProfile = await db
      .selectFrom('users')
      .select(['id', 'username', 'email', 'created_at', 'last_active_at'])
      .where('id', '=', req.user.id)
      .executeTakeFirst();

    if (!userProfile) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    res.status(200).json({ user: userProfile });
  } catch (error) {
    console.error('Profile fetch error:', error);
    res.status(500).json({ error: 'Server error fetching profile' });
  }
});

// PATCH /api/users/profile
router.patch('/profile', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const { username, email } = req.body;
    const updates: { username?: string; email?: string; last_active_at: string } = {
      last_active_at: new Date().toISOString(),
    };

    if (username !== undefined) {
      const trimmedUsername = String(username).trim();
      if (!trimmedUsername) {
        res.status(400).json({ error: 'Username cannot be empty.' });
        return;
      }
      updates.username = trimmedUsername;
    }

    if (email !== undefined) {
      const normalizedEmail = String(email).trim().toLowerCase();
      if (!normalizedEmail) {
        res.status(400).json({ error: 'Email cannot be empty.' });
        return;
      }
      updates.email = normalizedEmail;
    }

    if (!updates.username && !updates.email) {
      res.status(400).json({ error: 'Provide username or email to update.' });
      return;
    }

    const updatedUser = await db
      .updateTable('users')
      .set(updates)
      .where('id', '=', req.user.id)
      .returning(['id', 'username', 'email', 'created_at', 'last_active_at'])
      .executeTakeFirst();

    if (!updatedUser) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    res.status(200).json({ user: updatedUser });
  } catch (error) {
    const pgError = error as { code?: string };
    if (pgError?.code === '23505') {
      res.status(409).json({ error: 'That username or email is already in use.' });
      return;
    }
    console.error('Profile update error:', error);
    res.status(500).json({ error: 'Server error updating profile' });
  }
});

// Password reset
router.post('/forgot-password', async (req: Request, res: Response) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();

  if (!email) {
    res.status(400).json({ error: 'Email is required.' });
    return;
  }

  const response = {
    message: 'If an account matches that email, a password reset link has been sent.',
  };

  try {
    const user = await db
      .selectFrom('users')
      .select(['id', 'email'])
      .where('email', '=', email)
      .executeTakeFirst();

    // Always return the same response whether the account exists or not.
    if (!user) {
      res.status(200).json(response);
      return;
    }

    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256')
      .update(rawToken)
      .digest('hex');

    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await db
      .deleteFrom('password_reset_tokens')
      .where('user_id', '=', user.id)
      .execute();

    await db
      .insertInto('password_reset_tokens')
      .values({
        user_id: user.id,
        token_hash: tokenHash,
        expires_at: expiresAt,
      })
      .execute();

    const frontendUrl =
      process.env.FRONTEND_URL || 'http://localhost:5173';

    const resetUrl =
      `${frontendUrl.replace(/\/$/, '')}/reset-password?token=${rawToken}`;

    try {
      await sendPasswordResetEmail(user.email, resetUrl);
      console.log('Password reset email sent successfully');
    } catch (emailError) {
      console.error('Password reset email failed:', emailError);

      await db
        .deleteFrom('password_reset_tokens')
        .where('token_hash', '=', tokenHash)
        .execute();
    }

    res.status(200).json(response);
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Unable to process request.' });
  }
});

// Reset password using a valid reset token
router.post('/reset-password', async (req: Request, res: Response) => {
  const token = String(req.body?.token ?? '');
  const password = String(req.body?.password ?? '');

  if (!token || password.length < 6) {
    res.status(400).json({
      error: 'A valid token and password of at least 6 characters are required.',
    });
    return;
  }

  try {
    const tokenHash = createHash('sha256')
      .update(token)
      .digest('hex');

    const passwordHash = await bcrypt.hash(password, 10);

    const resetSuccessful = await db.transaction().execute(async (trx) => {
      // Delete the token inside the transaction.
      // This also prevents the same token from being reused.
      const tokenRecord = await trx
        .deleteFrom('password_reset_tokens')
        .where('token_hash', '=', tokenHash)
        .where('expires_at', '>', new Date())
        .returning(['user_id'])
        .executeTakeFirst();

      if (!tokenRecord) {
        return false;
      }

      await trx
        .updateTable('users')
        .set({ pass_hash: passwordHash })
        .where('id', '=', tokenRecord.user_id)
        .execute();

      // Invalidate any other outstanding reset tokens for this user.
      await trx
        .deleteFrom('password_reset_tokens')
        .where('user_id', '=', tokenRecord.user_id)
        .execute();

      return true;
    });

    if (!resetSuccessful) {
      res.status(400).json({
        error: 'Invalid or expired password reset link.',
      });
      return;
    }

    res.status(200).json({
      message: 'Your password has been reset successfully.',
    });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Unable to reset password.' });
  }
});

export default router;