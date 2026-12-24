// skilltree.js — the built-in skill trees.
//
// Each node is a real-life ability you can prove, not a pile of points.
//   tier   row in the tree (1 = foundations)
//   needs  node ids recommended first (drawn as lines)
//   proof  what "mastered" means: the thing you can actually do
//   goal   how progress is tracked:
//            { type: 'steps', items: [...] }            tick each one off
//            { type: 'count', target, unit }            tap + as you go
//            { type: 'auto', source: 'cybr', target, unit }  counted from your Everyday data
//            { type: 'once' }                            one-time milestone (exam, job…)
//   rust   days without practice before the skill goes rusty (omit = never rusts)
//   refresh a short quest that knocks the rust off

export const BRANCHES = [
  { id: 'cyber', name: 'Cybersecurity', blurb: 'From the command line to your first security job.' },
];

export const NODES = [
  // ---- tier 1: foundations
  {
    id: 'linux', branch: 'cyber', tier: 1, name: 'Linux command line',
    proof: 'Move around, read and change files, set permissions and chain commands without looking things up.',
    goal: { type: 'count', target: 15, unit: 'OverTheWire Bandit levels' },
    rust: 45, refresh: 'Beat 2 Bandit levels past where you stopped, or redo 3 old ones from memory.',
  },
  {
    id: 'net', branch: 'cyber', tier: 1, name: 'Networking basics',
    proof: 'Explain how a packet gets from your laptop to a website and read real traffic in Wireshark.',
    goal: { type: 'steps', items: [
      'Subnet a /24 into four networks by hand',
      'Explain the TCP 3-way handshake out loud',
      'Capture your own traffic in Wireshark and find a DNS lookup',
      'Find the TLS handshake in a capture and name the cipher suite',
      'Scan your own home network with nmap and explain every open port',
    ] },
    rust: 60, refresh: 'Capture 5 minutes of your own traffic and explain 3 things you see.',
  },
  {
    id: 'script', branch: 'cyber', tier: 1, name: 'Scripting',
    proof: 'Write a small Python or Bash script that saves you real time.',
    goal: { type: 'steps', items: [
      'Write a script that reads a log file and counts failed logins',
      'Write a script that calls a web API and saves the result',
      'Put one of your scripts on GitHub',
    ] },
    rust: 45, refresh: 'Write a 20-line script for something annoying this week.',
  },

  // ---- tier 2
  {
    id: 'school', branch: 'cyber', tier: 3, name: 'Cyber coursework', needs: ['crypto', 'forensics'],
    proof: 'Keep up with your cyber classes: finished assignments are counted automatically from School.',
    goal: { type: 'auto', source: 'cybr', target: 20, unit: 'cyber assignments done' },
  },
  {
    id: 'crypto', branch: 'cyber', tier: 2, name: 'Applied crypto', needs: ['net'],
    proof: 'Know which tool fits which job (hashing, symmetric, public-key, signatures) and set one up for real.',
    goal: { type: 'steps', items: [
      'Run an HTTPS server with a real certificate',
      'Explain hashing vs encryption vs signing to someone else',
      'Encrypt and sign a file with GPG and verify it on another device',
      'Explain one secret-sharing or key-exchange scheme in your own words',
    ] },
    rust: 90, refresh: 'Explain public-key crypto to a friend without notes.',
  },
  {
    id: 'forensics', branch: 'cyber', tier: 2, name: 'Digital forensics', needs: ['linux'],
    proof: 'Image a drive, recover deleted files and write up what happened, so someone else could follow it.',
    goal: { type: 'steps', items: [
      'Make a forensic image and check its hash',
      'Recover a deleted file from an image',
      'Build a timeline of activity from file metadata',
      'Write a full investigation report',
    ] },
    rust: 90, refresh: 'Work one forensics challenge from a CTF archive.',
  },
  {
    id: 'web', branch: 'cyber', tier: 2, name: 'Web app security', needs: ['net', 'script'],
    proof: 'Find and explain the common web bugs: SQL injection, XSS, broken login, access control.',
    goal: { type: 'count', target: 12, unit: 'PortSwigger Academy labs' },
    rust: 45, refresh: 'Solve 2 PortSwigger labs in a topic you haven\'t touched.',
  },

  // ---- tier 3
  {
    id: 'box', branch: 'cyber', tier: 3, name: 'Root a box solo', needs: ['linux', 'web'],
    proof: 'Take an easy TryHackMe or Hack The Box machine from zero to root with no walkthrough.',
    goal: { type: 'count', target: 3, unit: 'boxes rooted without a walkthrough' },
    rust: 60, refresh: 'Root one easy box without hints.',
  },
  {
    id: 'lab', branch: 'cyber', tier: 3, name: 'Home lab', needs: ['linux', 'net'],
    proof: 'Run your own small network of VMs where you attack one machine and catch it on another.',
    goal: { type: 'steps', items: [
      'Set up 2+ VMs on their own network',
      'Add a firewall and write your own rules',
      'Send logs to one place (e.g. Wazuh or an ELK stack)',
      'Attack one VM and find the evidence in your logs',
    ] },
    rust: 90, refresh: 'Boot the lab, patch it, and run one new attack against it.',
  },
  {
    id: 'ctf', branch: 'cyber', tier: 4, name: 'Compete in a CTF', needs: ['script', 'crypto'],
    proof: 'Play a live capture-the-flag and solve challenges in at least two categories.',
    goal: { type: 'count', target: 5, unit: 'flags in a live CTF' },
    rust: 120, refresh: 'Join the next live CTF, even for 2 hours.',
  },

  // ---- tier 4–5: milestones
  {
    id: 'writeup', branch: 'cyber', tier: 4, name: 'Public write-up', needs: ['box'],
    proof: 'Publish a clear write-up of a box or challenge you solved, on GitHub or a blog.',
    goal: { type: 'count', target: 2, unit: 'write-ups published' },
  },
  {
    id: 'cert', branch: 'cyber', tier: 4, name: 'First certification', needs: ['net', 'crypto', 'forensics'],
    proof: 'Pass an entry-level security exam (for example CompTIA Security+).',
    goal: { type: 'once' },
  },
  {
    id: 'job', branch: 'cyber', tier: 5, name: 'Security internship or job', needs: ['lab', 'writeup', 'cert'],
    proof: 'Get paid to do security work.',
    goal: { type: 'once' },
  },
];
