import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { db } from '../database';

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

export default router;