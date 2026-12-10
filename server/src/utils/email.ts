
import { createTransport } from 'nodemailer'

export async function sendPasswordResetEmail(
  recipient: string,
  resetUrl: string
): Promise<void> {
  const gmailUser = process.env.GMAIL_USER
  const gmailPassword = process.env.GMAIL_APP_PASSWORD

  if (!gmailUser || !gmailPassword) {
    throw new Error('Gmail credentials are not configured.')
  }

  const transporter = createTransport({
    service: 'gmail',
    auth: {
      user: gmailUser,
      pass: gmailPassword.replace(/\s/g, ''),
    },
  })

  await transporter.sendMail({
    from: `"DialectLab" <${gmailUser}>`,
    to: recipient,
    subject: 'Reset Your DialectLab Password',
    text: `You requested a password reset.

Reset your password here:
${resetUrl}

This link expires in 15 minutes. If you did not request this, ignore this email.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 500px; margin: auto;">
        <h2>Reset Your DialectLab Password</h2>
        <p>You requested a password reset.</p>
        <p><a href="${resetUrl}">Reset Your Password</a></p>
        <p>This link expires in 15 minutes.</p>
        <p>If you did not request this, ignore this email.</p>
      </div>
    `,
  })
}
