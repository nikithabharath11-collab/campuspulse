'use strict';

const store = require('./store');

const outbox = [];

function topicArn() {
  return process.env.SNS_TOPIC_ARN || '';
}

function ticketEmail(ticket) {
  const status = String(ticket.status || 'open').replace('_', ' ');
  const blockName = ticket.blockName || 'your hostel block';
  const subject = `CampusPulse: Wi-Fi ticket for ${blockName} is ${status}`;
  const body = [
    `Your Wi-Fi ticket for ${blockName} is now ${status}.`,
    '',
    'Campus staff updated this ticket on the CampusPulse desk.',
    'Open CampusPulse to see the latest status. In-app notifications stay on either way.',
    '',
    'You asked for these emails in Profile. If you did not confirm the Amazon SNS subscription email, confirm that message first.',
  ].join('\n');
  return { subject, body };
}

function snsClient() {
  const { SNSClient, PublishCommand, SubscribeCommand, UnsubscribeCommand, ListSubscriptionsByTopicCommand } = require('@aws-sdk/client-sns');
  return {
    client: new SNSClient({}),
    PublishCommand,
    SubscribeCommand,
    UnsubscribeCommand,
    ListSubscriptionsByTopicCommand,
  };
}

async function subscribeEmail(profile) {
  const topic = topicArn();
  if (!topic) {
    return { alertStatus: 'local-preview', subscriptionArn: '' };
  }
  try {
    const sns = snsClient();
    const result = await sns.client.send(
      new sns.SubscribeCommand({
        TopicArn: topic,
        Protocol: 'email',
        Endpoint: profile.email,
        ReturnSubscriptionArn: true,
        Attributes: {
          FilterPolicy: JSON.stringify({ userSub: [profile.sub] }),
          FilterPolicyScope: 'MessageAttributes',
        },
      })
    );
    return {
      alertStatus: 'pending',
      subscriptionArn: result.SubscriptionArn || '',
    };
  } catch (err) {
    console.error('SNS subscribe failed', err);
    return { alertStatus: 'error', subscriptionArn: profile.subscriptionArn || '' };
  }
}

async function unsubscribeEmail(profile) {
  const topic = topicArn();
  if (!topic || !profile?.email) return;
  try {
    const sns = snsClient();
    let arn = profile.subscriptionArn;
    if (!arn || arn === 'pending confirmation') {
      const listed = await sns.client.send(new sns.ListSubscriptionsByTopicCommand({ TopicArn: topic }));
      const match = (listed.Subscriptions || []).find((row) => row.Endpoint === profile.email && row.Protocol === 'email');
      arn = match?.SubscriptionArn;
    }
    if (arn && arn !== 'pending confirmation') {
      await sns.client.send(new sns.UnsubscribeCommand({ SubscriptionArn: arn }));
    }
  } catch (err) {
    console.error('SNS unsubscribe failed', err);
  }
}

async function publishTicketUpdate(ticket) {
  const email = ticketEmail(ticket);
  const reporters = ticket.reporterSubs || [];
  for (const sub of reporters) {
    const profile = await store.get(`USER#${sub}`, 'PROFILE');
    if (!profile?.emailAlerts) continue;
    const record = {
      sub,
      email: profile.email,
      subject: email.subject,
      body: email.body,
      status: ticket.status,
      blockName: ticket.blockName,
      at: new Date().toISOString(),
    };
    if (!topicArn()) {
      outbox.push(record);
      continue;
    }
    try {
      const sns = snsClient();
      await sns.client.send(
        new sns.PublishCommand({
          TopicArn: topicArn(),
          Subject: email.subject.slice(0, 100),
          Message: email.body,
          MessageAttributes: {
            userSub: { DataType: 'String', StringValue: sub },
          },
        })
      );
      outbox.push(record);
    } catch (err) {
      console.error('SNS publish failed', err);
    }
  }
  return email;
}

function published() {
  return outbox.slice();
}

function resetOutbox() {
  outbox.length = 0;
}

module.exports = {
  ticketEmail,
  subscribeEmail,
  unsubscribeEmail,
  publishTicketUpdate,
  published,
  resetOutbox,
};
