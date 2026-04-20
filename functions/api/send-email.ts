export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { request } = context;
    const body = await request.json() as {
      to: string | string[];
      subject: string;
      html: string;
      text?: string;
      attachments?: Array<{ filename: string; content: string }>;
      provider: 'resend';
      apiKey: string;
      fromEmail: string;
    };

    // Validate required fields
    if (!body.to || !body.subject || !body.html) {
      return new Response(JSON.stringify({ error: '缺少必要参数：to, subject, html' }), {
        status: 400,
        headers: corsHeaders(),
      });
    }

    if (!body.provider || !body.apiKey) {
      return new Response(
        JSON.stringify({ error: '缺少邮件服务配置：provider 和 apiKey' }),
        { status: 400, headers: corsHeaders() }
      );
    }

    if (body.provider !== 'resend') {
      return new Response(
        JSON.stringify({ error: `不支持的邮件服务提供商: ${body.provider}` }),
        { status: 400, headers: corsHeaders() }
      );
    }

    // Normalize recipients
    const recipients = Array.isArray(body.to) ? body.to : [body.to];

    // Validate email addresses
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const invalidEmails = recipients.filter(e => !emailRegex.test(e));
    if (invalidEmails.length > 0) {
      return new Response(
        JSON.stringify({ error: `邮箱格式不正确: ${invalidEmails.join(', ')}` }),
        { status: 400, headers: corsHeaders() }
      );
    }

    // Validate from email
    const fromEmail = body.fromEmail || 'onboarding@resend.dev';
    const fromDisplay = '质量整改通知';
    const fromField = fromEmail.includes('@')
      ? `${fromDisplay} <${fromEmail}>`
      : fromEmail;

    // Build request to Resend API
    const resendBody: Record<string, unknown> = {
      from: fromField,
      to: recipients,
      subject: body.subject,
      html: body.html,
    };

    if (body.text) {
      resendBody.text = body.text;
    }

    // Add attachments if provided
    if (body.attachments && body.attachments.length > 0) {
      resendBody.attachments = body.attachments.map(att => ({
        filename: att.filename,
        content: att.content,
      }));
    }

    // Send via Resend API
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${body.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(resendBody),
    });

    const result = await response.json();

    if (!response.ok) {
      console.error('Resend API error:', result);

      // Provide helpful error messages based on common issues
      let errorMessage = '邮件发送失败';
      let errorHint = '';

      if (response.status === 401) {
        errorMessage = 'API密钥无效或已过期';
        errorHint = '请在系统设置中检查Resend API Key是否正确';
      } else if (response.status === 403) {
        errorMessage = '发件域名未验证';
        errorHint = '请在 Resend 控制台中验证您的企业域名后重试';
      } else if (response.status === 422) {
        errorMessage = '请求参数错误';
        if (result.message?.includes('domain')) {
          errorHint = '发件域名未在Resend中验证，请先验证域名';
        } else if (result.message?.includes('email')) {
          errorHint = '收件人邮箱地址可能有误';
        } else {
          errorHint = result.message || '请检查发件人邮箱和收件人地址';
        }
      } else if (response.status === 429) {
        errorMessage = '发送频率超限';
        errorHint = '请求过于频繁，请稍后重试';
      }

      return new Response(
        JSON.stringify({
          error: errorMessage,
          hint: errorHint,
          details: result,
        }),
        { status: response.status, headers: corsHeaders() }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        messageId: result.id,
        message: '邮件发送成功',
      }),
      { status: 200, headers: corsHeaders() }
    );

  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '服务器错误';
    console.error('Email send error:', error);
    return new Response(
      JSON.stringify({ error: '服务器错误', message }),
      { status: 500, headers: corsHeaders() }
    );
  }
};

// Handle CORS preflight
export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
};

function corsHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}
