export const INITIAL_CANNED_RESPONSES: ReadonlyArray<{
  category: string;
  label: string;
  content: string;
}> = [
  {
    category: 'Troubleshooting',
    label: 'Hardware Power Cycle',
    content:
      'Hello {{customer_name}},\n\nPlease perform a full power cycle on your device: shut down the system, disconnect the power cable for 30 seconds, reconnect, and restart. Please confirm if ticket {{ticket_id}} persists after reboot.',
  },
  {
    category: 'Troubleshooting',
    label: 'VPN & DNS Cache Flush',
    content:
      'Hello {{customer_name}},\n\nPlease disconnect from the corporate VPN, open Command Prompt or Terminal, execute "ipconfig /flushdns" (or "sudo dscacheutil -flushcache" on macOS), and reconnect. Let us know if internal services are accessible.',
  },
  {
    category: 'Troubleshooting',
    label: 'Clear Browser Cache & Cookies',
    content:
      'Please clear your browser cookies and cached images/files (or try in a private/incognito browsing window). Afterwards, refresh the page to see if the issue with "{{ticket_title}}" clears.',
  },
  {
    category: 'Information Request',
    label: 'Request Screenshot / Error Log',
    content:
      'Hello {{customer_name}},\n\nCould you please attach a full-screen screenshot showing the exact error message or dialogue for ticket {{ticket_id}}, along with the browser console log (F12 > Console tab) if applicable?',
  },
  {
    category: 'Information Request',
    label: 'Request Step-by-Step Reproduction',
    content:
      'To help us isolate the root cause of "{{ticket_title}}", could you share the exact steps to reproduce this behavior (e.g., URL visited, buttons clicked, expected vs actual outcome)?',
  },
  {
    category: 'Status & Escalation',
    label: 'Escalate to Tier 2 Engineering',
    content:
      'Hello {{customer_name}},\n\nTicket {{ticket_id}} has been escalated to Tier 2 Infrastructure & Backend Engineering for detailed telemetry and log analysis. We will follow up with an update within 4 hours.\n\nBest regards,\n{{agent_name}}',
  },
  {
    category: 'Status & Escalation',
    label: 'Upstream Vendor / Provider Escalation',
    content:
      'We have opened an urgent upstream support incident with the service provider regarding ticket {{ticket_id}}. We are monitoring the vendor SLA and will update you as soon as new status is reported.',
  },
  {
    category: 'Resolution',
    label: 'Resolution Applied / Verification',
    content:
      'Hello {{customer_name}},\n\nWe have applied the configuration fix for "{{ticket_title}}". Please verify normal operation and let us know if everything is functioning as expected!\n\nBest regards,\n{{agent_name}}',
  },
  {
    category: 'Resolution',
    label: 'Issue Resolved / Ready to Close',
    content:
      'The reported issue on ticket {{ticket_id}} has been diagnosed and resolved. If no further issues occur, you may confirm resolution in the customer portal. Feel free to reply if you need any further assistance!\n\nThank you,\n{{agent_name}}',
  },
];
