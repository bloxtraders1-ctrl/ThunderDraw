'use strict';
const { termsVersion } = require('./terms-version.cjs');
const { requirements } = require('./wager-policy.cjs');

const pages = {
  rules: ['Platform rules', 'Check stakes, outcomes and reward requirements before you play.', [
    ['Who can play', 'You must be at least 18 and meet any higher minimum age where you live. You may use ThunderDraw only where the activity is permitted.'],
    ['How games settle', 'Check the stake, available prizes, and odds or payout schedule in each game before confirming. In Mystery Boxes, the selected box sets the possible drops. Case Battles use the selected packs and battle mode to calculate the result. Originals show their own payout rules.'],
    ['Promotional credits', 'Each offer sets its eligibility, claim window, credit amount and withdrawal conditions. Check the offer before claiming. Rewards and prizes from free packs require 5× qualifying wagering. Deposit bonuses follow the specific terms shown in the wallet.'],
    ['Weekly and Monthly Races', 'Race standings rank qualifying wagers for each displayed period. Game contribution rates, low-risk adjustments and prizes appear on the race page. Credited race prizes require 5× qualifying wagering before withdrawal.'],
    ['Recorded results', 'Check your account history if a page disconnects or an animation freezes. Contact support with the round or payment reference if something looks wrong.']
  ]],
  disclaimer: ['Disclaimer', 'What to expect from the site, game displays and third-party services.', [
    ['Game outcomes', 'Games involve chance. Past results do not predict future outcomes. You can lose the amount you stake.'],
    ['Service interruptions', 'Page displays may lag or become unavailable. Use your recorded history to check an interrupted round and report any discrepancy.'],
    ['Product images and prices', 'Images illustrate listed items. Check the item description, price and available redemption options before confirming.'],
    ['Third-party services', 'Your payment provider or external wallet has its own terms, network fees and support process.']
  ]],
  accessibility: ['Accessibility', 'Get help when a screen, control or game is difficult to use.', [
    ['Using the site', 'We aim to provide clear labels, visible keyboard focus, readable text and layouts that work on smaller screens.'],
    ['Report a barrier', 'Contact ThunderDraw support with the page name, device or browser, and what you were trying to do. Let us know how you would prefer us to respond.']
  ]],
  aml: ['Anti-money laundering', 'Rules for using the wallet and keeping payments traceable.', [
    ['Permitted use', 'Use payment methods and destinations you are authorized to control. Do not use ThunderDraw to move proceeds from unlawful activity, conceal the source of funds, or bypass posted restrictions.'],
    ['Payment records', 'Keep transaction references and check the network before sending funds. If a transaction looks wrong, contact support with its reference. Never share passwords, recovery codes or wallet private keys.'],
    ['Related terms', 'The Terms & Conditions explain when ThunderDraw may review or restrict account activity.']
  ]],
  'code-of-ethics': ['Code of ethics', 'Our commitments for fair play, honest information and respectful conduct.', [
    ['Fair play', 'Play within the displayed game rules. Do not coordinate with other players to manipulate outcomes or abuse promotions.'],
    ['Clear information', 'We aim to show prices, odds, eligibility and restrictions where you make a decision. Report information that appears incorrect or outdated.'],
    ['Respect and responsible play', 'Treat other players and support staff with respect. Take a break if play stops being enjoyable, and contact support for help with account controls.']
  ]],
  'complaints-policy': ['Complaints policy', 'How to report a problem and share the details we need.', [
    ['Submit a complaint', 'Contact ThunderDraw support and include your account code, the date, the feature involved, and any round or payment reference. Remove personal information from screenshots unless support requests it through a secure channel.'],
    ['What happens next', 'Support can ask for more information, check the relevant records and explain the outcome. Reply in your existing support thread if you have new information or want the issue reviewed again.']
  ]],
  'cookie-policy': ['Cookie policy', 'How browser storage supports sign-in and site features.', [
    ['Essential cookies', 'ThunderDraw uses cookies to maintain signed-in sessions and complete sign-in checks. Blocking these cookies can prevent account and wallet features from working.'],
    ['Browser storage', 'Some preferences and preview interactions may use local browser storage. You can clear this data in your browser settings.'],
    ['External services', 'If you use an external sign-in provider or follow a third-party link, that service controls cookies on its own pages.']
  ]],
  'editorial-policy': ['Editorial policy', 'How we write and update game instructions, offers and help pages.', [
    ['Check the information shown at play', 'The game screen provides the current stake, odds, prize options and controls. Offer pages provide the terms for their promotions.'],
    ['Report a correction', 'Tell ThunderDraw support which page or offer contains unclear or inaccurate information so we can check it against the current feature.']
  ]],
  faq: ['Frequently asked questions', 'Answers about payments, game records, rewards and your account.', [
    ['Why is my deposit still pending?', 'Deposits require cashier approval after you submit the transaction reference. Check Profile → Payments → Pending deposits.'],
    ['Where can I see my withdrawal progress?', 'Open Wallet → Withdraw to see how much qualifying wager is left. You can track the request itself under Profile → Payments → Withdrawals.'],
    ['How do I check a game result?', 'Check the relevant history tab in Profile. If the result is unclear, give support the game or round reference.'],
    ['How do I change my profile picture?', 'Use Upload photo under Profile → Account. Choose a PNG, JPEG or WebP image up to 1 MB.']
  ]],
  'privacy-policy': ['Privacy policy', 'What information the site uses and how to contact us about it.', [
    ['Information you provide', 'Account details may include your display name, email, sign-in method and uploaded profile photo. Wallet records include payment references and withdrawal destinations.'],
    ['Information created by site use', 'We record account activity such as gameplay, rewards, transaction decisions and sign-ins. Technical information can include IP addresses and browser information used to operate and protect the service.'],
    ['How information is used', 'ThunderDraw uses this information to provide account features, settle games, process requests, respond to support and protect the service. We may share information with providers when needed to deliver a service or where required by law.'],
    ['Public leaderboards', 'Race standings may display your name and qualifying wager. The privacy setting in your account can replace your name with Private player on public leaderboards.'],
    ['Retention and requests', 'Contact support for help accessing, correcting or deleting your personal information. Some records may need to be kept to resolve transactions or meet applicable obligations.']
  ]],
  tac: ['Terms & Conditions', 'The conditions for using ThunderDraw, running your account and moving funds.', [
    ['Eligibility and accounts', 'You must be at least 18 and meet applicable age and location restrictions. Keep your information accurate, use your own account and protect your credentials.'],
    ['Wallet and payments', 'The minimum standard deposit is $5 and the minimum withdrawal is $15. Check the receiving address, asset and network before you send funds. Deposits and withdrawal requests are processed through the cashier.'],
    ['Qualifying wagering', `Standard deposits require qualifying wagers equal to the original deposit. Before withdrawing, qualify by wagering ${requirements.tip}× the amount of each new tip received, including the player-funded share of Chat Rain. Race prizes, free-pack prizes and other site rewards require 5×. Opt-in deposit bonuses require the qualifying wagering displayed for that offer. Low-risk bets can count at a reduced rate. Check your current progress in the wallet.`],
    ['Tipping and promotions', 'The minimum tip is $1. The tip must fit within your available balance. Check the recipient before confirming. Rewards, bonus rates and VIP milestones are subject to the displayed offer and eligibility rules.'],
    ['Game records and errors', 'Review the stake and game rules before confirming. If you believe a result, balance or credit is wrong, contact support with a reference so we can review the record.'],
    ['Account review and KYC verification', 'ThunderDraw may review an account at any time when reasonably necessary to verify eligibility, protect account security, investigate suspected fraud or meet applicable legal and regulatory obligations. We may require initial or additional Know Your Customer (KYC) checks, including confirmation of age, identity, address, account ownership, payment method ownership or source of funds where appropriate. Verification should take place at the earliest reasonably practicable opportunity. A withdrawal request alone is not a reason to delay payment for information that could reasonably have been requested earlier. In this private staging environment, do not submit real identity documents or financial information.'],
    ['Verification process and temporary restrictions', 'Where necessary and legally permitted, ThunderDraw may temporarily restrict affected gameplay, promotions, transfers, deposits or withdrawals while a review is conducted. We will identify the information reasonably required, provide secure submission instructions where a lawful verification service is available, and conduct the review promptly. Never send identity documents, passwords, private keys or recovery phrases through public chat. Restrictions must be proportionate and reviewed once the relevant facts are established.'],
    ['One account per person — multiple accounts prohibited', 'Each individual may register and use only one personal ThunderDraw account. Creating, controlling, sharing or playing on multiple accounts, whether simultaneously or separately, is strictly prohibited. Do not use another person’s identity, create replacement accounts to evade restrictions or self-exclusion, or coordinate accounts to obtain duplicate bonuses, referral rewards or unfair game advantages. Contact support to resolve an accidental duplicate before further use. A shared device, network or household is not by itself proof of a violation.'],
    ['Prohibited activity and fair play', 'Fraud, identity impersonation, falsified documents, unauthorized payments, collusion, manipulation of game results, exploitation of technical errors, abuse of promotional offers or referral systems, and circumvention of account restrictions are prohibited. Report suspected technical errors to support rather than exploiting them. Legitimate wins and losses must be settled under the published game rules. Wager farming is strictly prohibited. ThunderDraw may put your account under review for suspected wager farming and, if the review confirms a violation, void the portion of your balance directly attributable to it where permitted by applicable law.'],
    ['Enforcement, invalid winnings and account closure', 'Following an evidence-based review of a confirmed material violation, ThunderDraw may, where lawful and proportionate, suspend or close an account, revoke improperly obtained promotional credits, and void specific bets, prizes or winnings directly attributable to proven fraud, collusion or multi-account abuse. ThunderDraw will not automatically confiscate legitimate deposits, unrelated winnings or the entire account balance solely because verification is pending, documents are missing or an account is suspected of a violation. Remaining lawful funds will be handled in accordance with applicable law and regulatory obligations. We will communicate the reason and scope of restrictions unless legally prohibited.'],
    ['Review, complaints and appeals', 'If you disagree with a review, restriction or voided outcome, contact support with your account code and the relevant game or transaction references. You may request a review of the decision and provide relevant information. Where applicable, we will explain the available complaints and independent dispute-resolution process. Nothing in these terms overrides mandatory consumer rights or lawful access to funds.'],
    ['Content and external services', 'Use ThunderDraw content and features for your own account. Third-party brands and services retain their own rights and may have separate terms.'],
    ['Complaints and consumer rights', 'Start with ThunderDraw support and keep your relevant transaction or game references. These terms do not limit rights that cannot be waived under applicable law.']
  ]]
};
const { escapeHTML } = require('./account-pages.cjs');
function hasPolicy(key) { return Object.hasOwn(pages, key); }

function policyPage(key, cashWallet = false) {
  const [title, description, sections] = pages[key];
  return { title, body: `<main class="td-policy">
    <header class="td-policy-hero"><a href="/en/policies">ThunderDraw policies</a><h1>${escapeHTML(title)}</h1>
      <p>${escapeHTML(description)}</p>${key === 'tac' ? `<p>Terms version: ${escapeHTML(termsVersion)} · ${cashWallet ? 'Cash wallet transfers are available. Demo balances cannot be withdrawn.' : 'Virtual credits only; no real-money services are available.'}</p>` : ''}</header>
    <div class="td-policy-layout">
      <nav aria-label="Policies">${Object.entries(pages).map(([slug, [label]]) =>
        `<a href="/en/policies/${slug}"${slug === key ? ' aria-current="page"' : ''}>${escapeHTML(label)}</a>`).join('')}</nav>
      <article>${sections.map(([heading, copy]) => `<section><h2>${escapeHTML(heading)}</h2><p>${escapeHTML(cashWallet && heading === 'Qualifying wagering'
          ? 'Only available cash in the cash wallet can be withdrawn. Demo balances and promotional credits stay separate.'
          : cashWallet && heading === 'Where can I see my withdrawal progress?'
            ? 'Open Wallet and check Cash activity for the status of your request.'
            : cashWallet && heading === 'Why is my deposit still pending?'
              ? 'Use Cash activity in Wallet to check the status of a submitted transaction.'
              : copy)}</p></section>`).join('')}
      <section class="td-policy-links" aria-label="Related links"><a href="/en/policies/tac">Terms &amp; Conditions</a>
        <a href="/en/policies/complaints-policy">Complaints</a><a href="/en/race#race-rules">Race wagering rules</a></section></article>
    </div>
  </main>` };
}
module.exports = { hasPolicy, policyPage };
