'use client';

import { DoneMessage, SignedOut, SomeoneChanged } from '@/components/admin/kit';
import DropPost from '@/components/admin/posts/DropPost';
import FigureCheck from '@/components/admin/posts/FigureCheck';
import FigurePicker from '@/components/admin/posts/FigurePicker';
import { keptWords, keepWords } from '@/components/admin/posts/keep';
import { fullLink, shortLink } from '@/components/admin/posts/links';
import PictureChooser, { type PictureChoice } from '@/components/admin/posts/PictureChooser';
import { inRightFormat, withoutMismatch, withoutOld } from '@/components/admin/posts/postPicture';
import { fromFigure, sourcesOf, useFigureOfPost, type Figure } from '@/components/admin/posts/posts';
import { KENYA, momentOf, shortKenya, suggestedTime } from '@/components/admin/posts/times';
import { Where, WhenToPost, type When } from '@/components/admin/posts/WhereAndWhen';
import { KINDS, kindFrom } from '@/components/admin/posts/words';
import { Box, Button, Choices, LinkButton } from '@/components/kit';
import type { PictureStyle } from '@/components/admin/kit/types';
import { clock } from '@/lib/admin/nights';
import { pictureName, shownBy, stillShows } from '@/lib/admin/pictureMatch';
import { inStyle } from '@/lib/admin/pictureStyles';
import { pictureWords, saveFigurePicture } from '@/lib/admin/savePicture';
import layout from '@/components/admin/posts/posts.module.css';
import GeneratedEvidence from './GeneratedEvidence';
import { useAuth } from '@/lib/auth/AuthProvider';
import { consumeApprovedTraversal, useUnsavedHistoryGuard } from '@/lib/navigation/historyGuard';
import useComposerErrors from './useComposerErrors';
import SocialArchiveControls from './SocialArchiveControls';
import useDeliveryWorkerReadiness from './useDeliveryWorkerReadiness';

import { decodePost, decodePublication, DocumentTarget, MediaReference, PublishInput, SocialAccount, SocialApiError, SocialDraftInput, SocialPost, SocialSystemStatus, SocialValidation, socialApi, toSocialError } from '@/lib/api/social';
import { rememberPicture, useMediaCapabilities, useSavedPictures } from '@/lib/hooks/useSocialMedia';
import { useQueryClient } from '@tanstack/react-query';
import { useSocialDeliveryStatus, useSocialMutation, useSocialPost } from '@/lib/hooks/useSocial';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { copyPreparationIssues, draftFingerprint, emptyDocument, httpsUrl, postDestinationIssue, platformLabels, resolveCivilTime, resolveContent, supportedFormats, targetHints } from './socialDocument';
import SocialMedia from './SocialMedia';
import { automaticMediaFormats } from './automaticMediaFormat';
import type { MediaAsset } from '@/lib/api/socialMedia';
import SocialScheduleControls from './SocialScheduleControls';
import { SocialErrorBanner } from './SocialNotice';
import TikTokControls from './TikTokControls';
import { clearChangedTikTokConfirmations } from './tiktokConsent';
import SocialOverrides from './SocialOverrides';
import SocialPreview from './SocialPreview';
import SocialResults from './SocialResults';
import SocialDeliveryHistory from './SocialDeliveryHistory';
import styles from './social.module.css';

/** As people write them: each with its mark. */
const typed = (hashtags: readonly string[]) => hashtags.map(tag => tag.startsWith('#') ? tag : `#${tag}`).join(' ');
function draftInput(post?: SocialPost): SocialDraftInput {
  return post ? { title: post.title, content_type: post.content_type, document: post.document, references: post.references } : { title: '', content_type: 'announcement', document: emptyDocument(), references: [] };
}
function dispatchStarted(post?: SocialPost) {
  return post?.targets.some(t => ['dispatching', 'processing', 'retry_wait', 'reconciling', 'published', 'failed', 'outcome_unknown'].includes(t.state)) ?? false;
}

const NEEDS_PICTURE = new Set(['instagram', 'tiktok']);
/** The page was left, or another admin signed in, while something was being saved. Nobody's words need keeping for that. */
const MOVED_ON = 'The review session changed. Refresh the current draft.';
const PUT_BACK = 'Your words are back. Nothing was lost.';

/**
 * Checks, writes and approves one post: the figure beside its report, the words,
 * how it will look, then where and when. What is rarely needed is behind "More".
 */
export default function SocialComposer({ initialPost, startFrom, startStyle = null, startOwn, accounts, accountsAvailable = true, system, onSaved, onApproved, onLeave, copySlot, onDirtyChange }: {
  initialPost?: SocialPost;
  /** A new post's figure. Everything is filled in from it. */
  startFrom?: Figure;
  /** How its picture is drawn, or a picture of the owner's own in its place */
  startStyle?: PictureStyle | null; startOwn?: MediaAsset;
  accounts: SocialAccount[]; accountsAvailable?: boolean; system?: SocialSystemStatus;
  onSaved?: (post: SocialPost) => void;
  /** `said` is what the next page tells the owner, and `undo` whether it can still be taken back */
  onApproved?: (post: SocialPost, said: string, undo: boolean) => void;
  /** After a post is dropped, or a new one is thrown away */
  onLeave?: (dropped?: SocialPost) => void;
  /** Where "Copy to a new post" goes, when the page has a place for it in its title */
  copySlot?: HTMLElement | null;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { user } = useAuth();
  const actor = user?.id;
  const currentActor = useRef(actor);
  currentActor.current = actor;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const contextIsCurrent = () => mounted.current && currentActor.current === actor;
  const [post, setPost] = useState(initialPost);
  const [kept] = useState(() => keptWords(actor, initialPost?.id));
  const client = useQueryClient(), capabilities = useMediaCapabilities().data;
  /** Can a picture we draw be saved, and so go out with a post? */
  const canSave = !!capabilities?.upload_available && capabilities.allowed_mime_types.includes('image/jpeg');
  const [input, setInput] = useState(() => {
    if (kept) return kept;
    const draft = draftInput(initialPost);
    if (startOwn) draft.document.master.media = [{ asset_id: startOwn.id, alt_text: startOwn.default_alt_text, caption_asset_id: null }];
    const filled = startFrom ? fromFigure(startFrom, draft, accounts, canSave) : draft;
    return startOwn ? { ...filled, document: inRightFormat(filled.document, accounts, new Map([[startOwn.id, startOwn]])) } : filled;
  });
  const [hashtagText, setHashtagText] = useState(() => typed(input.document.master.hashtags));
  const [dirty, setDirty] = useState(!!kept);
  // The figure just picked. A saved post's figure is looked up by the server instead.
  const [picked, setPicked] = useState(kept ? undefined : startFrom);
  const [picking, setPicking] = useState(!initialPost);
  // How the figure's picture is drawn. Empty is the figure's own way.
  const [style, setStyle] = useState(startStyle);
  const [leftOut, setLeftOut] = useState(false);
  const [making, setMaking] = useState(false);
  const made = useRef(new Map<string, MediaAsset>());
  const [blank, setBlank] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [both, setBoth] = useState(false);
  // Your own words, while you look at someone else's version. Undo puts them back.
  const [putAside, setPutAside] = useState<SocialDraftInput>();
  const [signedOut, setSignedOut] = useState(false);
  const confirmNavigationClick = useUnsavedHistoryGuard(dirty, input);
  const [activeAccount, setActiveAccount] = useState(input.document.targets[0]?.account_id ?? '');
  const [validation, setValidation] = useState<{ version: number; value: SocialValidation }>();
  const [error, setError] = useState<SocialApiError>();
  const [message, setMessage] = useState(kept ? PUT_BACK : '');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const composerContext = useId();
  const mediaOperations = useRef(new Set<string>());
  const [mediaPending, setMediaPending] = useState(false);
  const archiveRunning = useRef(false);
  const [archivePending, setArchivePending] = useState(false);
  function archiveBusyChanged(active: boolean) { archiveRunning.current = active; setArchivePending(active); }
  const commandBusy = busy || mediaPending || archivePending;
  function mediaBusyChanged(scope: string, active: boolean) {
    if (active) mediaOperations.current.add(scope); else mediaOperations.current.delete(scope);
    setMediaPending(mediaOperations.current.size > 0);
  }
  const [acknowledged, setAcknowledged] = useState<string[]>([]);
  const [attested, setAttested] = useState(false);
  const [resumeReason, setResumeReason] = useState('');
  const planned = initialPost?.publication;
  const [when, setWhen] = useState<When>(planned?.scheduled_for ? 'at' : 'now');
  const [localTime, setLocalTime] = useState(() => planned?.requested_local_time?.slice(0, 16) ?? suggestedTime());
  const [timezone, setTimezone] = useState(planned?.schedule_timezone ?? KENYA);
  const [offsetChoice, setOffsetChoice] = useState('');
  const autoAttempt = useRef('');
  const mediaMimeTypes = useRef(new Map<string, string>());
  const [isMobile, setIsMobile] = useState(false);
  const {editorRef,errorId,fieldIssueProps,fieldLinks,selectField}=useComposerErrors(error,input.document.targets,activeAccount,setActiveAccount);
  const mutation = useSocialMutation();
  const live = useSocialPost(post?.id);
  const latestPost = live.data && (!initialPost || live.data.version >= initialPost.version) ? live.data : initialPost;
  const effectivePost = latestPost && post && latestPost.version >= post.version ? latestPost : post;
  const delivery = useSocialDeliveryStatus(effectivePost);
  const currentPublication = effectivePost?.publication;
  const authorizationMatches = !!currentPublication && effectivePost?.editorial_state === 'approved' && currentPublication.approved_by !== null && currentPublication.revision_id === post?.revision_id && effectivePost.targets.length === input.document.targets.length && effectivePost.targets.length > 0 && new Set(effectivePost.targets.map(t => t.id)).size === effectivePost.targets.length && input.document.targets.every(selected => effectivePost.targets.filter(t => t.account_id === selected.account_id && t.platform === accounts.find(a => a.id === selected.account_id)?.platform).length === 1);
  const readyAuthorization = authorizationMatches && !currentPublication?.scheduled_for && effectivePost!.targets.every(t => t.state === 'ready');
  const cancelledAuthorization = authorizationMatches && effectivePost!.targets.every(t => t.state === 'cancelled');
  const civil = useMemo(() => resolveCivilTime(localTime, timezone), [localTime, timezone]);
  const selectedTime = civil.candidates.length === 1 ? civil.candidates[0] : civil.candidates.find(c => c.offset === offsetChoice);
  const stale = !!(latestPost && post && latestPost.version > post.version);
  const locked = dispatchStarted(latestPost) || dispatchStarted(post) || effectivePost?.editorial_state === 'archived';
  const target = input.document.targets.find(t => t.account_id === activeAccount);
  const account = accounts.find(a => a.id === target?.account_id);

  /* ── The figure, and its picture ── */
  const saidBy = useFigureOfPost(initialPost ? post?.id : undefined, post?.revision_id);
  const figure = picked ?? saidBy.data?.figure ?? null;
  const savedIds = Array.from(new Set([...input.document.master.media, ...input.document.targets.flatMap(t => t.overrides.media?.value ?? [])].map(item => item.asset_id)));
  const { known, looking } = useSavedPictures(savedIds);
  const firstSaved = input.document.master.media[0], drawn = firstSaved ? shownBy(known.get(firstSaved.asset_id)) : null;
  const ownId = firstSaved && !drawn && !looking ? firstSaved.asset_id : null;
  const styleNow = style ?? drawn?.style ?? null;
  /** Do the words still say the figure? If not, its picture would be wrong beside them. */
  const says = !!figure && stillShows(input.document.master.text, figure.sentence);
  /** The figure's picture goes out with this post: it is made when the post is saved or approved. */
  const makes = canSave && says && !leftOut && (!firstSaved || !!drawn);
  const pictureMissing = makes && known.get(firstSaved?.asset_id ?? '')?.filename !== pictureName(figure!, styleNow);
  /** Will this account get a picture or a video? */
  const getsPicture = (t?: DocumentTarget) => {
    const content = resolveContent(input.document.master, t);
    return !t?.overrides.media && (makes || !!drawn) ? makes && stillShows(content.text, figure!.sentence) : content.media.length > 0;
  };
  const needsPicture = (t: DocumentTarget) => NEEDS_PICTURE.has(accounts.find(a => a.id === t.account_id)?.platform ?? '');

  // A check of a post whose picture isn't made yet would only say that it has none.
  const valid = !dirty && !stale && !!post && validation?.version === post.version && !(pictureMissing && input.document.targets.some(needsPicture)) ? validation.value : undefined;
  // Never accept a valid=true envelope that omits/duplicates a selected destination.
  const selectedIds = input.document.targets.map(t => t.account_id);
  const distinctSelection = new Set(selectedIds).size === selectedIds.length;
  const hasContentChanges = !post || draftFingerprint(post) !== draftFingerprint(input);
  /** Did the check cover exactly these words, for every place the post goes? */
  const confirms = (result: SocialValidation | undefined, draft: SocialDraftInput) => !!result?.valid && distinctSelection && draft.document.targets.length > 0 && result.errors.length === 0 && result.targets.length === draft.document.targets.length && draft.document.targets.every(t => {
    const connected = accounts.find(a => a.id === t.account_id);
    const content = resolveContent(draft.document.master, t);
    return !postDestinationIssue(content) && !!connected && connected.publishing_enabled && connected.connection_state === 'connected' && result.targets.filter(v => {
      const preview = v.resolved_preview;
      return v.account_id === t.account_id && v.platform === connected.platform && v.valid && v.errors.length === 0 && preview && preview.account_id === t.account_id && preview.platform === connected.platform && preview.format === t.format && preview.text === content.text && preview.link === content.link && JSON.stringify(preview.hashtags) === JSON.stringify(content.hashtags) && preview.assets.length === content.media.length && preview.assets.every((asset, i) => asset.asset_id === content.media[i].asset_id && asset.caption_asset_id === content.media[i].caption_asset_id && (content.media[i].alt_text == null || asset.alt_text === content.media[i].alt_text));
    }).length === 1;
  });
  const allValid = confirms(valid, input);
  const warningsOf = (result?: SocialValidation) => result ? [...result.warnings, ...result.targets.flatMap(t => t.warnings)] : [];
  const warnings = warningsOf(valid);
  const warningCodes = Array.from(new Set(warnings.map(w => w.code)));
  const warningsAccepted = warningCodes.every(code => acknowledged.includes(code));
  const publicationGates = !commandBusy && !locked && !pictureMissing && accountsAvailable && system?.publishing_enabled === true && allValid && warningsAccepted && ['draft', 'pending_review', 'approved'].includes(post?.editorial_state ?? '');
  const canPublish = publicationGates && (!currentPublication || readyAuthorization);
  const canResume = publicationGates && cancelledAuthorization && !!resumeReason.trim();
  const canSubmit = !commandBusy && !locked && !stale && (!post || hasContentChanges || ['draft', 'rejected'].includes(post.editorial_state));
  const preparationIssues = copyPreparationIssues(input, accounts);
  const workerIssue = useDeliveryWorkerReadiness(system?.worker);
  const reviewRequired = error?.code === 'REVIEW_ATTESTATION_REQUIRED' && !attested;
  const canPublishNow = canPublish && !workerIssue && !reviewRequired;
  const readinessId = useId();
  const publicationIssues: string[] = [];
  if (!system) publicationIssues.push('We can’t tell right now if posting is on.');
  else if (!system.publishing_enabled) publicationIssues.push('Posting is off.');
  if (workerIssue) publicationIssues.push(workerIssue);
  const accountIssues: string[] = [];
  if (!accountsAvailable) accountIssues.push('We can’t read the connected accounts right now.');
  if (!input.document.targets.length) accountIssues.push('Pick where it goes.');
  if (!distinctSelection) accountIssues.push('An account is picked twice. Pick each one once.');
  for (const selected of input.document.targets) {
    const connected = accounts.find(a => a.id === selected.account_id);
    if (!connected) accountIssues.push('An account it goes to is gone. Untick it, or connect it again.');
    else {
      if (!connected.publishing_enabled) accountIssues.push(`${connected.display_name}: posting to this account is off.`);
      if (connected.connection_state !== 'connected') accountIssues.push(`${connected.display_name}: this account isn’t connected.`);
    }
  }
  publicationIssues.push(...Array.from(new Set(accountIssues)));
  if (reviewRequired) publicationIssues.push('Tick “The figure matches the report” first. This kind of post needs it.');
  if (mediaPending) publicationIssues.push('A picture is still being added. Wait for it to finish.');
  if (!post || dirty) publicationIssues.push('Save and check it first.');
  else if (stale) publicationIssues.push('Someone changed this post. Look at theirs first.');
  else if (!valid || pictureMissing) publicationIssues.push('Save and check it first.');
  else if (!allValid) publicationIssues.push('The check found something to fix. It is listed above.');
  if (valid && !warningsAccepted) publicationIssues.push('Read and tick each warning above.');
  if (currentPublication && !readyAuthorization) publicationIssues.push('It is already approved with a time, or was stopped. See “What happened” below.');
  if (post && !['draft', 'pending_review', 'approved'].includes(post.editorial_state)) publicationIssues.push('Put it back in To check first.');
  if (commandBusy && !mediaPending) publicationIssues.push('Wait for the last change to finish.');

  /* ── The one button ── */
  const pickerOpen = !locked && !blank && (picking || !picked && !!saidBy.data?.needs_a_figure && !figure);
  function pick(next: Figure) {
    // The picture of the figure before goes first. The owner's own picture stays.
    const filled = fromFigure(next, { ...input, document: withoutOld(input.document, known, next) }, accounts, canSave);
    edit(filled, next); setHashtagText(typed(filled.document.master.hashtags)); setPicked(next); setStyle(null); setLeftOut(false);
    if (!filled.document.targets.some(t => t.account_id === activeAccount)) setActiveAccount(filled.document.targets[0]?.account_id ?? '');
  }
  function choosePicture(choice: PictureChoice) {
    setLeftOut(false);
    if ('assetId' in choice) changeMasterMedia([{ asset_id: choice.assetId, alt_text: choice.asset?.default_alt_text ?? null, caption_asset_id: null }], choice.asset);
    else { setStyle(choice.style); takePictureOff(); }
  }
  /** Takes the post's own picture off. The words stay as they are, so what was ticked about them stays too. */
  function takePictureOff() {
    if (firstSaved) setInput(previous => ({ ...previous, document: inRightFormat({ ...previous.document, master: { ...previous.document.master, media: [] } }, accounts, known) }));
    if (firstSaved || canSave) { setDirty(true); setValidation(undefined); setAcknowledged([]); }
  }
  function leavePictureOut() { setLeftOut(true); takePictureOff(); }
  /**
   * The post with the picture it shows. The picture is made from the figure now,
   * unless the post has that same one already, so an old number never goes out.
   */
  async function withPicture(draft: SocialDraftInput): Promise<SocialDraftInput> {
    let document = withoutOld(draft.document, known, figure), all = known;
    if (makes) {
      const name = pictureName(figure!, styleNow);
      if (!document.master.media.some(item => known.get(item.asset_id)?.filename === name)) {
        setMaking(true);
        try {
          const asset = made.current.get(name) ?? await saveFigurePicture(figure!, styleNow, { actor: actor!, capabilities: capabilities! });
          if (!contextIsCurrent()) throw new SocialApiError('ACCESS_DENIED', MOVED_ON);
          made.current.set(name, asset); rememberPicture(client, actor, asset);
          all = new Map([...Array.from(known), [asset.id, asset]]);
          document = { ...document, master: { ...document.master, media: [{ asset_id: asset.id, alt_text: pictureWords(figure!), caption_asset_id: null }] } };
        } finally { if (contextIsCurrent()) setMaking(false); }
      }
    }
    if (document === draft.document && !drawn) return draft;
    return { ...draft, document: inRightFormat(withoutMismatch(document, all), accounts, all) };
  }
  const queued = !!currentPublication && !effectivePost?.targets.every(t => t.state === 'ready');
  const waiting = effectivePost?.editorial_state === 'approved' && !!currentPublication && !queued;
  const approveIssue = mediaPending ? 'A picture is still being added.'
    : looking ? 'Looking up its picture…'
    : stale ? 'Someone changed this post. Look at theirs first.'
      : !input.document.master.text.trim() ? pickerOpen ? 'Pick a figure first.' : 'Write the words first.'
        : accountIssues[0] ?? input.document.targets.map(t => {
          const on = accounts.find(a => a.id === t.account_id)!, content = resolveContent(input.document.master, t);
          if (needsPicture(t) && !getsPicture(t)) return makes ? `The words on ${platformLabels[on.platform]} say something else than the picture, and it needs one.` : `${platformLabels[on.platform]} needs a picture, and this post has none${canSave ? '' : ' that can be sent yet'}.`;
          return postDestinationIssue(content) && 'The link must go to a page on auditgava.com.';
        }).find(Boolean)
        ?? (when === 'at' && !selectedTime ? 'Pick a day and a time.'
          : when === 'at' && Date.parse(selectedTime!.utc) <= Date.now() ? 'That time has passed. Pick a later one.'
            : !attested ? 'Tick “The figure matches the report” first.' : undefined);
  const canApprove = !commandBusy && !locked && !queued && !approveIssue;

  // A delivery/approval command can advance the post version without changing
  // its immutable content revision. Reconcile only a clean, idle editor; never
  // adopt remote input or reset a person's review state from a status refresh.
  useEffect(() => {
    if (!post || !latestPost || dirty || commandBusy || running.current || archiveRunning.current || mediaOperations.current.size
        || latestPost.version <= post.version || latestPost.id !== post.id || latestPost.revision_id !== post.revision_id
        || draftFingerprint(post) !== draftFingerprint(input) || draftFingerprint(latestPost) !== draftFingerprint(post)) return;
    setPost(latestPost);
  }, [post, latestPost, input, dirty, commandBusy]);

  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 600px)');
    const update = () => setIsMobile(media.matches);
    update(); media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { if (consumeApprovedTraversal()) return; event.preventDefault(); event.returnValue = ''; };
    const linkGuard = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (!link || link.target === '_blank' || link.hasAttribute('download') || !link.href || event.defaultPrevented
          || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (new URL(link.href).pathname !== window.location.pathname) {
        if (!confirmNavigationClick(event)) event.preventDefault();
      }
    };
    window.addEventListener('beforeunload', beforeUnload); document.addEventListener('click', linkGuard, true);
    return () => { window.removeEventListener('beforeunload', beforeUnload); document.removeEventListener('click', linkGuard, true); };
  }, [dirty, confirmNavigationClick]);

  // A saved post can hold a picture that no longer matches. It comes off as soon as we know what it shows.
  useEffect(() => {
    if (locked || queued || waiting || looking || withoutOld(input.document, known, figure) === input.document) return;
    edit(input); setMessage('Its old picture came off, because it doesn’t show what the post says now.');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- typing does the same in edit()
  }, [known, looking, figure]);

  function edit(given: SocialDraftInput, about: Figure | null = figure) {
    const document = withoutOld(given.document, known, about);
    const next = document === given.document ? given : { ...given, document: inRightFormat(document, accounts, known) };
    setInput(previous => clearChangedTikTokConfirmations(previous, next)); setDirty(true); setValidation(undefined); setAcknowledged([]); setAttested(false); setError(undefined); setMessage(''); setPutAside(undefined);
  }
  function changeTarget(next: DocumentTarget) { edit({ ...input, document: { ...input.document, targets: input.document.targets.map(t => t.account_id === next.account_id ? next : t) } }); }
  function select(id: string, checked: boolean) {
    const targets = checked ? [...input.document.targets, { account_id: id, format: 'text' as const, overrides: {} }] : input.document.targets.filter(t => t.account_id !== id);
    const document = { ...input.document, targets };
    edit({ ...input, document: checked && firstSaved ? inRightFormat(document, accounts, known) : document });
    if (checked) setActiveAccount(id); else if (activeAccount === id) setActiveAccount(targets[0]?.account_id ?? '');
  }
  function adopt(saved: SocialPost) {
    setPost(saved); setInput(draftInput(saved)); setDirty(false); setValidation(undefined); setAcknowledged([]); setAttested(false); setBoth(false);
    setHashtagText(typed(saved.document.master.hashtags));
    if (!saved.document.targets.some(t => t.account_id === activeAccount)) setActiveAccount(saved.document.targets[0]?.account_id ?? '');
  }
  /** Saves the words and leaves the post in To check. */
  async function save(draft: SocialDraftInput = input): Promise<SocialPost> {
    if (!contextIsCurrent()) throw new SocialApiError('ACCESS_DENIED', MOVED_ON);
    if (post && draftFingerprint(post) === draftFingerprint(draft)) { if (dirty) adopt(post); return post; }
    const submitted = { ...draft, title: draft.title.trim() || Array.from(draft.document.master.text.trim().split(/\r?\n/)[0]).slice(0, 180).join('') || 'Untitled draft' };
    const saved = await mutation.run(post ? `/posts/${encodeURIComponent(post.id)}` : '/posts', post ? { ...submitted, expected_version: post.version, for_check: true } : { ...submitted, for_check: true }, value => {
      const result = decodePost(value);
      if (post && (result.id !== post.id || result.version <= post.version || result.revision_id === post.revision_id)) throw new SocialApiError('INVALID_RESPONSE', 'The save did not confirm a new revision of this post. Your local edits remain here; refresh before continuing.');
      if (draftFingerprint(result) !== draftFingerprint(submitted)) throw new SocialApiError('INVALID_RESPONSE', 'The saved content differs from the submitted draft. Your local edits remain here; no destination or content has been silently discarded.');
      if (!post && (result.origin_type !== 'manual' || !['draft', 'pending_review'].includes(result.editorial_state) || result.publication || result.targets.length)) throw new SocialApiError('INVALID_RESPONSE', 'The create response did not confirm an unpublished manual draft. Refresh before continuing.');
      return result;
    }, { method: post ? 'patch' : 'post', postId: post?.id });
    if (!contextIsCurrent()) throw new SocialApiError('ACCESS_DENIED', MOVED_ON);
    adopt(saved); return saved;
  }
  async function perform(action: () => Promise<void>) {
    if (running.current || archiveRunning.current || mediaOperations.current.size > 0) return;
    running.current = true; setBusy(true); setError(undefined); setMessage(''); setPutAside(undefined);
    try { await action(); } catch (e) {
      const failure = toSocialError(e);
      if (failure.code === 'ACCESS_DENIED' && failure.message !== MOVED_ON && (dirty || !post) && keepWords(actor, post?.id, input) && contextIsCurrent()) setSignedOut(true);
      if (!contextIsCurrent()) return;
      setError(failure);
      if (failure.code === 'VERSION_CONFLICT') void live.refetch();
      if (['VERSION_CONFLICT', 'TARGET_VALIDATION_FAILED', 'PUBLISHING_PAUSED', 'ACCOUNT_UNAVAILABLE', 'INVALID_RESPONSE'].includes(failure.code)) {
        setValidation(undefined); setAcknowledged([]);
      }
    } finally { running.current = false; if (contextIsCurrent()) setBusy(false); }
  }
  /** `byItself` is the check that runs when a post opens: it shows what it found and says nothing more, so the page doesn't move. */
  async function validate(byItself = false) {
    await perform(async () => {
      const saved = await save(byItself ? input : await withPicture(input));
      if (!contextIsCurrent()) return;
      const result = await socialApi.validate(saved.id, saved.version);
      if (!contextIsCurrent()) return;
      setValidation({ version: saved.version, value: result }); setAcknowledged([]);
      if (!byItself) setMessage(result.valid ? 'Saved and checked.' : 'Saved. The check found something to fix.');
    });
  }
  // Validation reads the exact saved revision. Generated edits/media are saved
  // after a short idle window; this never approves, schedules or publishes.
  const autoFingerprint = draftFingerprint(input);
  useEffect(() => {
    if (post?.origin_type !== 'generated' || locked || stale || commandBusy || !accountsAvailable || (!dirty && !!currentPublication?.scheduled_for)) return;
    if (!dirty && validation?.version === post.version) return;
    const attempt = `${post.id}:${post.version}:${autoFingerprint}`;
    if (autoAttempt.current === attempt) return;
    const timer = setTimeout(() => {
      if (running.current || archiveRunning.current || mediaOperations.current.size) return;
      autoAttempt.current = attempt;
      void validate(true);
    }, dirty ? 750 : 0);
    return () => clearTimeout(timer);
    // validate captures this exact document/revision. Busy/attempt guards prevent loops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post?.id, post?.version, post?.origin_type, autoFingerprint, dirty, validation?.version, locked, stale, commandBusy, accountsAvailable, currentPublication?.scheduled_for]);

  function changeMasterMedia(media: SocialDraftInput['document']['master']['media'], selectedAsset?: MediaAsset) {
    if (selectedAsset?.mime_type) { mediaMimeTypes.current.set(selectedAsset.id, selectedAsset.mime_type); rememberPicture(client, actor, selectedAsset); }
    const document = automaticMediaFormats({ ...input.document, master: { ...input.document.master, media } }, accounts, mediaMimeTypes.current);
    edit({ ...input, document });
  }

  async function prepareCopy() {
    if (!post || dirty) return;
    await perform(async () => {
      const result = await mutation.run(`/posts/${encodeURIComponent(post.id)}/prepare`, {
        expected_version: post.version, revision_id: post.revision_id, reason: 'Prepare current verified source copy, contextual hashtags and AuditGava destination.'
      }, value => {
        const prepared = decodePost(value);
        if (prepared.id !== post.id || prepared.version <= post.version || prepared.revision_id === post.revision_id || prepared.origin_type !== 'generated') throw new SocialApiError('INVALID_RESPONSE', 'The prepared draft response did not confirm a new revision. Refresh before continuing.');
        return prepared;
      }, { postId: post.id });
      adopt(result); setMessage('The words, hashtags and link were written again from the source. Read them.');
    });
  }

  async function publish(scheduled: boolean) {
    if (!post || !(scheduled ? canPublish : canPublishNow)) return;
    await perform(async () => {
      const body: PublishInput = { expected_version: post.version, revision_id: post.revision_id, acknowledged_warning_codes: acknowledged, ...(attested ? { review_attestation: { facts_checked: true, sources_checked: true } } : {}) };
      if (scheduled && (!selectedTime || Date.parse(selectedTime.utc) <= Date.now())) throw new SocialApiError('INVALID_SCHEDULE_TIME', 'Choose a future, unambiguous schedule time.');
      const result = await mutation.run(`/posts/${encodeURIComponent(post.id)}/${scheduled ? 'schedule' : 'publish'}`, scheduled ? { ...body, schedule: { local_time: localTime.length === 16 ? `${localTime}:00` : localTime, timezone, utc_offset: selectedTime!.offset } } : body, value => {
        return acceptedReceipt(value, scheduled ? selectedTime!.utc : undefined);
      }, { postId: post.id });
      setValidation(undefined); setMessage(`${scheduled ? 'Scheduled' : 'Sending'} to ${result.targets.length} ${result.targets.length === 1 ? 'account' : 'accounts'}. What happened on each one shows below.`);
    });
  }
  function acceptedReceipt(value: unknown, expectedSchedule?: string) {
    const receipt = decodePublication(value);
    const authorizedTargets = currentPublication ? effectivePost?.targets : undefined;
    const stableAuthorization = !currentPublication || receipt.publication_id === currentPublication.id && !!authorizedTargets && receipt.targets.every(t => authorizedTargets.filter(authorized => authorized.id === t.id && authorized.account_id === t.account_id && authorized.platform === t.platform).length === 1);
    if (!post || receipt.post_id !== post.id || receipt.targets.length !== selectedIds.length || new Set(receipt.targets.map(t => t.id)).size !== selectedIds.length || !selectedIds.every(id => receipt.targets.filter(t => t.account_id === id && t.platform === accounts.find(a => a.id === id)?.platform && t.status === 'queued').length === 1) || !stableAuthorization || !Number.isFinite(Date.parse(receipt.scheduled_for ?? '')) || (expectedSchedule && Date.parse(receipt.scheduled_for!) !== Date.parse(expectedSchedule))) throw new SocialApiError('INVALID_RESPONSE', 'The publication receipt did not confirm the exact post, authorization, schedule and every selected destination. Refresh results before continuing; the original command key is preserved.');
    return receipt;
  }
  async function resume() {
    if (!post || !canResume) return;
    await perform(async () => {
      const originalDue = currentPublication?.scheduled_for ? Date.parse(currentPublication.scheduled_for) : undefined;
      const body = { expected_version: post.version, revision_id: post.revision_id, acknowledged_warning_codes: acknowledged, reason: resumeReason.trim(), ...(attested ? { review_attestation: { facts_checked: true, sources_checked: true } } : {}) };
      const result = await mutation.run(`/posts/${encodeURIComponent(post.id)}/resume`, body, value => {
        const receipt = acceptedReceipt(value);
        const confirmedAt = Date.now(), resumedDue = Date.parse(receipt.scheduled_for!);
        // Target work uses max(now, original due), while the receipt may retain
        // the original schedule. A future schedule can expire during the call.
        if (originalDue !== undefined && (!Number.isFinite(originalDue) || (originalDue > confirmedAt ? resumedDue !== originalDue : resumedDue < originalDue || resumedDue > confirmedAt + 5_000))) throw new SocialApiError('INVALID_RESPONSE', 'The resume receipt changed the original future schedule or returned an unrelated overdue due time. The original command key was preserved.');
        return receipt;
      }, { postId: post.id });
      setValidation(undefined); setMessage(`Started again for ${result.targets.length} ${result.targets.length === 1 ? 'account' : 'accounts'}. What happened on each one shows below.`);
    });
  }
  async function editorial(action: 'submit' | 'cancel' | 'duplicate') {
    if (action === 'submit' && !canSubmit) return;
    await perform(async () => {
      const saved = !post || dirty ? await save() : post;
      const body = { expected_version: saved.version };
      const result = await mutation.run(`/posts/${encodeURIComponent(saved.id)}/${action}`, body, value => {
        const detail = decodePost(value);
        if (action !== 'duplicate' && detail.id !== saved.id) throw new SocialApiError('INVALID_RESPONSE', 'The command response belongs to another post. Your draft and the original command key were preserved.');
        return detail;
      }, { postId: saved.id });
      if (action === 'duplicate') { onSaved?.(result); if (!onSaved) window.location.assign(`/admin/posts/${result.id}`); }
      else adopt(result);
      setMessage(action === 'cancel' ? 'Stopped. Anything already on its way may still go out: look at each account below.' : action === 'submit' ? 'It is in To check.' : 'Copied to a new post.');
    });
  }
  /** The words are never lost for the sake of the picture: when it can't be made, they are saved without it. */
  async function keepForLater() {
    await perform(async () => {
      let draft = input, without = false;
      try { draft = await withPicture(input); } catch (e) { if (!contextIsCurrent()) throw e; without = true; }
      const saved = await save(draft);
      setMessage(without ? 'Saved without its picture, because we couldn’t make it. We try again when you approve.' : post && saved.revision_id === post.revision_id ? 'Nothing had changed, so there was nothing to save.' : 'Saved. It waits in To check.');
      if (!initialPost) onSaved?.(saved);
    });
  }
  /** One button: save what changed, check it, then approve it with its time. It stops at the first thing to fix or to read. */
  async function approve() {
    if (!canApprove) return;
    const plan = when === 'now' ? { when } : { when, schedule: { local_time: localTime.length === 16 ? `${localTime}:00` : localTime, timezone, utc_offset: selectedTime!.offset } };
    const due = when === 'at' ? selectedTime!.utc : null, accepted = acknowledged;
    await perform(async () => {
      let current = await save(await withPicture(input));
      if (!['pending_review', 'approved'].includes(current.editorial_state)) {
        const id = current.id;
        current = await mutation.run(`/posts/${encodeURIComponent(id)}/submit`, { expected_version: current.version }, value => {
          const detail = decodePost(value);
          if (detail.id !== id) throw new SocialApiError('INVALID_RESPONSE', 'The command response belongs to another post.');
          return detail;
        }, { postId: id });
        adopt(current);
      }
      // The figure was ticked for exactly these words, so saving them doesn't ask for it again.
      setAttested(true); setAcknowledged(accepted);
      const ready = current, result = await socialApi.validate(ready.id, ready.version);
      if (!contextIsCurrent()) return;
      setValidation({ version: ready.version, value: result });
      if (!confirms(result, draftInput(ready))) { setMessage('Saved, but not approved. The check found something to fix.'); return; }
      if (warningsOf(result).some(warning => !accepted.includes(warning.code))) { setMessage('Saved, but not approved yet. Read the warning and tick it, then approve.'); return; }
      const approved = await mutation.run(`/posts/${encodeURIComponent(ready.id)}/approve`, {
        expected_version: ready.version, revision_id: ready.revision_id, acknowledged_warning_codes: accepted,
        review_attestation: { facts_checked: true, sources_checked: true }, plan,
      }, value => {
        const detail = decodePost(value), kept = detail.publication;
        const time = (moment: string | null | undefined) => moment ? Date.parse(moment) : null;
        if (detail.id !== ready.id || detail.revision_id !== ready.revision_id || detail.editorial_state !== 'approved' || !kept || due !== null && time(kept.scheduled_for) !== time(due)) throw new SocialApiError('INVALID_RESPONSE', 'The approval did not confirm this post and its time. Refresh before continuing.');
        return detail;
      }, { postId: ready.id });
      adopt(approved);
      const waits = approved.targets.every(t => t.state === 'ready');
      const said = due ? `Approved. ${waits ? 'Once posting is on, it goes out' : 'It goes out'} ${shortKenya(due)}.` : waits ? 'Approved. It waits in Scheduled until you turn posting on.' : 'Approved. It is going out now.';
      if (onApproved) onApproved(approved, said, waits || !!due); else setMessage(said);
    });
  }
  const latestResults = latestPost && post && latestPost.version >= post.version ? latestPost.targets : post?.targets ?? [];
  const master = input.document.master;
  const changeMaster = (next: Partial<typeof master>) => edit({ ...input, document: { ...input.document, master: { ...master, ...next } } });
  const others = input.document.targets.slice(1).flatMap(t => { const a = accounts.find(a => a.id === t.account_id); return a ? [a] : []; });
  /** Opens "More" at one of its parts. */
  function openMore(part: string) {
    const more = editorRef.current?.querySelector<HTMLDetailsElement>('[data-more]'), found = more?.querySelector<HTMLElement>(`[data-part="${part}"]`);
    if (!more || !found) return;
    more.open = true;
    found.scrollIntoView?.({ block: 'center' }); (found.querySelector<HTMLElement>('button, input, select, textarea') ?? found).focus();
  }
  const media = <section tabIndex={-1} {...fieldIssueProps('document.master.media')}><SocialMedia label='Post' contextKey={`${post?.id ?? composerContext}:master`} onBusyChange={active => mediaBusyChanged('master', active)} media={master.media} onChange={changeMasterMedia} /></section>;
  const unsaved = dirty || !post;
  const copy = post && <Button disabled={commandBusy || dirty || stale} onClick={() => editorial('duplicate')}>Copy to a new post</Button>;

  // On a phone the buttons stay above the menu while there is something to save.
  // They are drawn on the body, so no frame around the page can hold them in.
  const bar = !locked && <div role='group' aria-label='Save or approve' className={`${layout.bar} ${isMobile && unsaved ? layout.barFixed : ''}`}>
    <p>{making ? 'Making the picture…' : approveIssue && !queued ? approveIssue
      : !system ? 'We can’t tell right now if posting is on.'
        : !system.publishing_enabled ? 'Posting is off, so it will wait in Scheduled until you turn it on.'
          : when === 'at' && selectedTime ? `Posting is on, so it goes out ${shortKenya(selectedTime.utc)}.` : 'Posting is on, so it goes out as soon as you approve it.'}</p>
    <div>
      {(!post || effectivePost?.editorial_state === 'pending_review') && <Button disabled={commandBusy || stale} onClick={() => post ? setDropping(true) : onLeave?.()}>Drop it</Button>}
      {post && !dirty && ['draft', 'rejected'].includes(effectivePost?.editorial_state ?? '') ? <Button disabled={!canSubmit} onClick={() => editorial('submit')}>Bring it back</Button>
        : <Button disabled={commandBusy || stale || !unsaved} onClick={keepForLater}>Save for later</Button>}
      {!queued && <Button kind='main' disabled={!canApprove} onClick={approve}>{when === 'at' ? 'Approve and schedule' : 'Approve'}</Button>}
    </div>
  </div>;

  return <article ref={editorRef} className={layout.post} aria-label='One post' data-saving={busy || undefined}>
    {/* What just happened, or what stands in the way */}
    <div className={layout.messages}>
      {signedOut && <SignedOut onSignIn={() => window.location.assign('/account')} />}
      {error && !signedOut && error.code !== 'VERSION_CONFLICT' && <SocialErrorBanner error={error} id={errorId} fieldLinks={fieldLinks} onFieldSelect={selectField} />}
      {live.error && <SocialErrorBanner error={live.error} onRetry={() => live.refetch()} />}
      {delivery.error && <SocialErrorBanner error={delivery.error} onRetry={() => delivery.refetch()} />}
      {message && <DoneMessage onUndo={putAside ? () => { edit(putAside); setHashtagText(typed(putAside.document.master.hashtags)); } : undefined}>{message}</DoneMessage>}
      {(stale || error?.code === 'VERSION_CONFLICT') && !commandBusy && <SomeoneChanged time={clock(latestPost?.updated_at ?? new Date().toISOString())} onSeeBoth={() => setBoth(true)}
        onUseTheirs={() => perform(async () => { const mine = dirty ? input : undefined; if (post) { adopt(await socialApi.post(post.id)); setPicked(undefined); setStyle(null); setLeftOut(false); } setPutAside(mine); setMessage('This is the post as the other admin saved it.'); })} />}
      {both && latestPost && <Box title='Both versions'><div className={layout.both}>
        <div><h3>Yours</h3><p className={styles.copy}>{master.text}</p></div><div><h3>Theirs</h3><p className={styles.copy}>{latestPost.document.master.text}</p></div>
      </div></Box>}
      {locked && <p className={styles.notice}>{effectivePost?.editorial_state === 'archived' ? 'This post was put away, so it can’t be changed. You can copy it to a new post.' : 'This post has started to go out, so it can’t be changed. You can copy it to a new post.'}</p>}
      {currentPublication && currentPublication.approved_by === null && <p className={styles.notice}>An automatic rule approved this one. To change its time, save new words and approve it yourself.</p>}
      {waiting && <p className={styles.notice}>Approved. {currentPublication?.scheduled_for ? `It goes out ${shortKenya(currentPublication.scheduled_for)}, once posting is on.` : 'It goes out once posting is on.'} If you change the words, you approve it again.</p>}
      {queued && !locked && currentPublication?.scheduled_for && <p className={styles.notice}>{cancelledAuthorization ? 'Stopped. It was due' : 'Approved. It goes out'} {shortKenya(currentPublication.scheduled_for)}. If you change the words, you approve it again.</p>}
    </div>

    <div className={layout.steps}>
      <div className={layout.stepFigure}>
        {pickerOpen ? <Box title={<><i>1</i>Pick a figure</>} foot={post ? picked && <LinkButton onClick={() => setPicking(false)}>Done</LinkButton> : <LinkButton onClick={() => { setBlank(true); setPicked(undefined); setInput(draftInput()); setHashtagText(''); setDirty(false); setAttested(false); }}>Start from a blank page instead</LinkButton>}>
          <FigurePicker picked={picked ?? null} onPick={pick} />
          {picked && <div className={layout.pickedProof}><FigureCheck figure={picked} words={master.text} sources={sourcesOf(input.references)} checked={attested} onCheck={setAttested} disabled={commandBusy} /></div>}
        </Box> : <Box title={<><i>1</i>Check the figure</>}>
          {initialPost && saidBy.isPending && !picked ? <p role='status' className={layout.looking}>Looking up the figure…</p>
            : <FigureCheck figure={figure} words={master.text} sources={dirty || !saidBy.data ? sourcesOf(input.references) : saidBy.data.sources} checked={attested} onCheck={setAttested} disabled={commandBusy || locked}
              unread={!!saidBy.error} onPick={locked ? undefined : () => { setBlank(false); setPicking(true); }} />}
        </Box>}
      </div>

      <div className={layout.stepWords}>
        <Box title={<><i>2</i>Read the words</>} foot={(others.length > 0 || master.media.length > 0) && !locked && <>
          {others.map(a => <LinkButton key={a.id} onClick={() => { setActiveAccount(a.id); openMore('account'); }}>Use different words on {platformLabels[a.platform]}</LinkButton>)}
          {master.media.length > 0 && <LinkButton className={layout.end} onClick={() => figure ? openMore('pictures') : editorRef.current?.querySelector<HTMLElement>('[data-social-field="document.master.media"] input')?.focus()}>Describe the picture for blind readers</LinkButton>}
        </>}>
          <fieldset disabled={busy || archivePending || locked} className={`${styles.destinations} ${layout.words}`}>
            <div>
              <div className={layout.label}><label htmlFor={fieldIssueProps('document.master.text').id}>Words</label><span>{Array.from(master.text).length} letters</span></div>
              <textarea rows={7} value={master.text} {...fieldIssueProps('document.master.text')} onChange={e => changeMaster({ text: e.target.value })} />
            </div>
            <div className={layout.two}>
              <div><label htmlFor={fieldIssueProps('document.master.link').id}>Link</label><input inputMode='url' autoCapitalize='none' spellCheck={false} value={shortLink(master.link)} {...fieldIssueProps('document.master.link')} onChange={e => changeMaster({ link: fullLink(e.target.value) })} /></div>
              <div><label htmlFor={fieldIssueProps('document.master.hashtags').id}>Hashtags</label><input autoCapitalize='none' value={hashtagText} {...fieldIssueProps('document.master.hashtags')} onChange={e => { setHashtagText(e.target.value); changeMaster({ hashtags: e.target.value.split(/\s+/).filter(Boolean) }); }} /></div>
            </div>
            <div><p className={layout.caption}>Picture</p>{!figure ? media
              : leftOut || !says && !ownId ? <div className={layout.leftOut}><p>{says ? 'No picture goes out with this post.' : 'The words don’t say this figure any more, so its picture is left out.'}</p>{says && <LinkButton onClick={() => choosePicture({ style: styleNow ?? figure.picture.style })}>Put the picture back</LinkButton>}</div>
                : <div className={layout.chooser}><PictureChooser figure={figure} value={ownId ? { assetId: ownId } : styleNow && { style: styleNow }} onChange={choosePicture} />{canSave && <LinkButton onClick={leavePictureOut}>Leave the picture out</LinkButton>}</div>}</div>
            {post?.origin_type === 'generated' && <section className={styles.fields} aria-label='Written by the site'>
              <p role='status'><strong>{dirty ? 'Your changes are being saved' : error?.code === 'SOURCE_REVIEW_REQUIRED' ? 'The source needs another look' : !accountsAvailable ? 'We can’t check the words right now' : preparationIssues.length ? 'The words need some work' : 'Read the saved words'}</strong></p>
              {accountsAvailable && preparationIssues.length > 0 && <ul aria-label='What the words still need'>{preparationIssues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
              <p className={styles.muted} role='status'>{busy ? 'Saving or checking…' : dirty ? 'Waiting to save your changes…' : validation?.version === post.version ? 'The saved words were checked.' : 'Checking the saved words…'}</p>
              <div><button type='button' className={styles.button} disabled={commandBusy || dirty || stale || locked} onClick={prepareCopy}>Write the words again from the source</button></div>
            </section>}
          </fieldset>

          {valid && <section className={styles.validation} aria-label='What the check found'>
            {allValid && !warnings.length && <p className={styles.muted}>Checked for every account. Nothing to fix.</p>}
            {!allValid && !valid.errors.length && !valid.targets.some(t => t.errors.length) && <p className={styles.notice}>The check didn’t cover every account this goes to. Save and check it again.</p>}
            {valid.errors.map((issue, i) => <p className={styles.notice} key={i}>{issue.message}</p>)}
            {valid.targets.filter(t => t.errors.length || t.warnings.length || !t.valid).map((t, index) => <div className={styles.validationTarget} key={`${t.account_id}-${index}`}><strong>{t.platform ? platformLabels[t.platform] : 'An account that’s gone'}: {t.valid ? 'OK' : 'something to fix'}</strong><ul>{[...t.errors, ...t.warnings].map((issue, i) => <li key={i}>{issue.message}</li>)}</ul></div>)}
            {warningCodes.map(code => <label className={styles.reviewCheck} key={code}><input type='checkbox' checked={acknowledged.includes(code)} disabled={commandBusy} onChange={e => setAcknowledged(e.target.checked ? [...acknowledged, code] : acknowledged.filter(c => c !== code))} />I read this: {warnings.filter(w => w.code === code).map(w => w.message).join(' ')}</label>)}
          </section>}

          <details className={layout.more} data-more><summary>More</summary><div>
            <fieldset disabled={busy || archivePending || locked} className={`${styles.destinations} ${styles.fields}`}>
              <div className={styles.twoFields}><label>Title<input value={input.title} {...fieldIssueProps('title')} onChange={e => edit({ ...input, title: e.target.value })} /></label><label>Kind of post<input list='post-kinds' value={KINDS[input.content_type] ?? input.content_type} {...fieldIssueProps('content_type')} onChange={e => edit({ ...input, content_type: kindFrom(e.target.value) })} /></label><datalist id='post-kinds'>{Object.values(KINDS).map(words => <option key={words} value={words} />)}</datalist></div>
              <section className={styles.fields} aria-label='The reports it is from'><h3>The reports it is from</h3>
                {input.references.map((reference, index) => <div className={styles.fields} key={index}><label>Report {index + 1}, address<input type='url' value={reference.url} {...fieldIssueProps(`references.${index}.url`)} onChange={e => edit({ ...input, references: input.references.map((r, i) => i === index ? { ...r, url: e.target.value } : r) })} /></label><label>Report {index + 1}, name<input value={reference.label ?? ''} {...fieldIssueProps(`references.${index}.label`)} onChange={e => edit({ ...input, references: input.references.map((r, i) => i === index ? { ...r, label: e.target.value } : r) })} /></label><div className={styles.actions}>{httpsUrl(reference.url) && <a href={httpsUrl(reference.url)} target='_blank' rel='noopener noreferrer'>Open report {index + 1}</a>}<button type='button' className={styles.button} onClick={() => edit({ ...input, references: input.references.filter((_, i) => i !== index) })}>Take out report {index + 1}</button></div></div>)}
                <div><button type='button' className={styles.button} onClick={() => edit({ ...input, references: [...input.references, { url: '' }] })}>Add a report</button></div>
              </section>
              {figure && <section className={styles.fields} aria-label='Pictures and video' data-part='pictures'><h3>Pictures and video</h3>{media}</section>}
              {target && <section className={styles.fields} aria-label='One account' data-part='account'><h3>Only on {account ? platformLabels[account.platform] : 'this account'}</h3>
                {input.document.targets.length > 1 && <Choices label='Which account' options={input.document.targets.map(t => { const a = accounts.find(a => a.id === t.account_id); return { value: t.account_id, label: a ? `On ${platformLabels[a.platform]}` : 'Gone' }; })} value={target.account_id} onChange={setActiveAccount} />}
                <fieldset tabIndex={-1} {...fieldIssueProps(`document.targets.${input.document.targets.indexOf(target)}`)} disabled={locked} className={`${styles.destinations} ${styles.fields}`}><label>What it goes out as<select {...fieldIssueProps(`document.targets.${input.document.targets.indexOf(target)}.format`)} value={target.format} onChange={e => changeTarget({ ...target, format: e.target.value as DocumentTarget['format'] })}>{(['text', 'image', 'carousel', 'video', 'reel'] as const).map(format => <option key={format} value={format}>{{ text: 'Words', image: 'One picture', carousel: 'Several pictures', video: 'Video', reel: 'Reel' }[format]}{supportedFormats(account).length && !supportedFormats(account).includes(format) ? ', not for this account' : ''}</option>)}</select></label>{targetHints(master, target, account).map((hint, index) => <p className={styles.notice} key={index}>{hint}</p>)}<p className={styles.muted}>{Array.from(resolveContent(master, target).text).length} letters on this account</p>{account?.platform === 'tiktok' && <TikTokControls key={`tiktok:${target.account_id}`} target={target} onChange={changeTarget} />}<SocialOverrides fieldIssueProps={field => fieldIssueProps(`document.targets.${input.document.targets.indexOf(target)}.overrides.${field}.value`)} key={target.account_id} contextKey={post?.id ?? composerContext} master={master} target={target} onMediaBusyChange={active => mediaBusyChanged(`account:${target.account_id}`, active)} onChange={changeTarget} /></fieldset>
              </section>}
            </fieldset>
            {post?.origin_type === 'generated' && <GeneratedEvidence key={post.revision_id} postId={post.id} revisionId={post.revision_id} expectedVersion={post.version} />}
            {!locked && <section className={styles.fields} aria-label='One step at a time'><h3>One step at a time</h3>
              <p className={styles.muted}>“Approve” does all of these for you.</p>
              <div className={styles.actions}><button type='button' className={styles.button} disabled={commandBusy || stale} onClick={() => validate()}>Save and check</button><button type='button' className={styles.button} disabled={!canSubmit} onClick={() => editorial('submit')}>Put it in To check</button><button type='button' className={styles.button} aria-describedby={readinessId} disabled={!canPublishNow} onClick={() => publish(false)}>Post it now</button><button type='button' className={styles.button} aria-describedby={readinessId} disabled={!canPublish || when !== 'at' || !selectedTime || Date.parse(selectedTime.utc) <= Date.now()} onClick={() => publish(true)}>Schedule it</button></div>
              <div id={readinessId} className={styles.muted}>{publicationIssues.length ? <ul>{publicationIssues.map(issue => <li key={issue}>{issue}</li>)}</ul> : <p>It can go out now.</p>}</div>
            </section>}
            {cancelledAuthorization && !locked && <div className={styles.fields}><h3>Start it again</h3><label>Why start it again?<input value={resumeReason} disabled={commandBusy} onChange={e => setResumeReason(e.target.value)} /></label><div><button type='button' className={styles.button} disabled={!canResume} onClick={resume}>Send what was stopped</button></div><p className={styles.muted}>Only what never went out is sent, at its own time. Anything older needs a new post.</p></div>}
            {post && effectivePost && <SocialArchiveControls onBusyChange={archiveBusyChanged} post={effectivePost} disabled={commandBusy || dirty || stale} onUpdated={adopt} />}
            {post && <div className={styles.actions}>{currentPublication && effectivePost?.editorial_state !== 'archived' && <button type='button' className={styles.button} disabled={commandBusy || stale || dirty} onClick={() => editorial('cancel')}>Stop what hasn’t gone out</button>}<button type='button' className={styles.button} disabled={commandBusy || live.isFetching} onClick={() => live.refetch()}>Load it again</button>{copySlot === undefined && copy}</div>}
          </div></details>
        </Box>
      </div>

      <div className={layout.stepLook}>
        <Box title='How it will look'>
          {input.document.targets.length > 1 && <Choices label='Where' options={input.document.targets.map(t => { const a = accounts.find(a => a.id === t.account_id); const twins = accounts.filter(b => b.platform === a?.platform).length > 1; return { value: t.account_id, label: a ? twins ? a.display_name : platformLabels[a.platform] : 'Gone' }; })} value={target?.account_id ?? ''} onChange={setActiveAccount} />}
          <SocialPreview master={master} target={target} account={account} figure={says && !leftOut ? inStyle(figure, styleNow) as Figure : null} pictureGoes={getsPicture(target)} validation={valid?.targets.find(t => t.account_id === target?.account_id)} />
        </Box>
      </div>

      {!locked && <div className={layout.stepWhere}>
        <Box title={<><i>3</i>Where and when</>}>
          <fieldset disabled={busy || archivePending} className={`${styles.destinations} ${layout.where}`} aria-label='Where'>
            {!accountsAvailable ? <p className={styles.notice}>We can’t read the connected accounts right now. What you picked is kept.</p> : !accounts.length && <p>No accounts are connected yet. You can still save the post.</p>}
            <Where accounts={accounts} targets={input.document.targets} getsPicture={getsPicture} storeOff={!canSave} onSelect={select} />
          </fieldset>
          {!queued && <WhenToPost postingOn={system?.publishing_enabled} when={when} onWhen={setWhen} localTime={localTime} onLocalTime={value => { setLocalTime(value); setOffsetChoice(''); }} timeZone={timezone} onTimeZone={value => { setTimezone(value); setOffsetChoice(''); }}
            error={civil.error} choices={civil.candidates} offset={offsetChoice} onOffset={setOffsetChoice} utc={selectedTime?.utc ?? momentOf(localTime, timezone)} disabled={commandBusy} />}
        </Box>
      </div>}

      <div className={layout.stepSave}>
        {isMobile && unsaved ? createPortal(<div data-social-actions-portal>{bar}</div>, document.body) : bar}
      </div>
    </div>

    {post && (latestResults.length > 0 || !!effectivePost?.publication || !!effectivePost?.historical_target_count || !!effectivePost?.cancellation) && <Box title='What happened'>
      {effectivePost?.editorial_state !== 'archived' && queued && effectivePost?.publication && effectivePost.publication.approved_by !== null && <SocialScheduleControls post={effectivePost} system={system} disabled={commandBusy || dirty || stale} onUpdated={adopt} />}
      <SocialResults readOnly={effectivePost?.editorial_state === 'archived'} targets={latestResults} accounts={accounts} postId={post.id} />
      {effectivePost?.cancellation && <p className={styles.notice}>{effectivePost.cancellation.message}{effectivePost.cancellation.in_flight_target_ids.length > 0 && ` ${effectivePost.cancellation.in_flight_target_ids.length} already on the way.`}</p>}
      {!!effectivePost?.historical_target_count && <SocialDeliveryHistory key={effectivePost.id} postId={effectivePost.id} preview={effectivePost.historical_targets} count={effectivePost.historical_target_count} accounts={accounts} />}
    </Box>}
    {copySlot && copy && createPortal(copy, copySlot)}
    {post && <DropPost post={dropping ? post : null} onClose={() => setDropping(false)} onDropped={dropped => { setDropping(false); adopt(dropped); if (onLeave) onLeave(dropped); else setMessage('Dropped. You can bring it back.'); }} />}
  </article>;
}
