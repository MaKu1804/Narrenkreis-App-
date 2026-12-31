import React, { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  MessageSquare,
  ThumbsUp,
  Star,
  BarChart2,
  Plus,
  Search,
  Send,
  CheckCircle2,
  Clock,
  MessageCircle,
  X,
  Trash2,
  Edit2,
  Users,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  UploadCloud,
  AlertCircle,
  Loader2,
  ZoomIn,
} from 'lucide-react';
import {
  UserProfile,
  Club,
  isPraesidiumMember,
  calculatePollResults,
  calculatePostRating,
} from '../../utils/clubLogic';
import { LinkifiedText } from '../LinkifiedText';
import {
  OzmForumPost,
  OzmForumCategory,
  OZM_FORUM_CATEGORIES,
  MAX_OZM_FORUM_IMAGES,
  validateOzmPostInput,
} from '../../utils/oberzugmarschallLogic';
import { compressImageFileToDataUrl } from '../../utils/mediaUpload';
import { MemberClubLogos } from '../ClubLogo';

interface OzmForumTabProps {
  posts: OzmForumPost[];
  currentUser: UserProfile;
  users: UserProfile[];
  clubs: Club[];
  onAddPost: (newPost: OzmForumPost) => void;
  onEditPost: (
    postId: string,
    updated: {
      title: string;
      content: string;
      category: OzmForumCategory;
      images?: string[];
    }
  ) => void;
  onDeletePost: (postId: string) => void;
  onRatePost: (postId: string, score: number) => void;
  onUpvotePost: (postId: string) => void;
  onVotePoll: (postId: string, optionId: string) => void;
  onAddComment: (postId: string, content: string) => void;
  onDeleteComment: (postId: string, commentId: string) => void;
}

export const OzmForumTab: React.FC<OzmForumTabProps> = ({
  posts,
  currentUser,
  users,
  clubs,
  onAddPost,
  onEditPost,
  onDeletePost,
  onRatePost,
  onUpvotePost,
  onVotePoll,
  onAddComment,
  onDeleteComment,
}) => {
  const isPraesidium = isPraesidiumMember(currentUser);

  const [selectedCategory, setSelectedCategory] = useState<string>('Alle');
  const [searchQuery, setSearchQuery] = useState('');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [expandedCommentsPostId, setExpandedCommentsPostId] = useState<string | null>(null);
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [expandedOptionVoters, setExpandedOptionVoters] = useState<Record<string, boolean>>({});
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  // Create form state
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<OzmForumCategory>('Allgemein');
  const [newImages, setNewImages] = useState<string[]>([]);
  const [isProcessingImages, setIsProcessingImages] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isDraggingImage, setIsDraggingImage] = useState(false);

  const [includePoll, setIncludePoll] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['Option 1', 'Option 2']);
  const [pollAllowMultiple, setPollAllowMultiple] = useState(false);

  // Edit state
  const [editingPost, setEditingPost] = useState<OzmForumPost | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<OzmForumCategory>('Allgemein');
  const [editImages, setEditImages] = useState<string[]>([]);
  const [editError, setEditError] = useState<string | null>(null);

  // Delete confirmation
  const [deleteConfirmPostId, setDeleteConfirmPostId] = useState<string | null>(null);

  const createImageInputRef = useRef<HTMLInputElement>(null);
  const editImageInputRef = useRef<HTMLInputElement>(null);

  const categories = ['Alle', ...OZM_FORUM_CATEGORIES];

  const getVoterInfo = (voterIdentifier: string) => {
    if (voterIdentifier === currentUser.id || voterIdentifier === currentUser.name) {
      const club = clubs.find(c => c.id === currentUser.clubId);
      return {
        id: currentUser.id,
        name: currentUser.name,
        clubName: club?.shortName || club?.name || '',
        avatar: currentUser.avatar || 'MK',
        isCurrent: true,
      };
    }

    const found = users.find(
      u => u.id === voterIdentifier || u.name.toLowerCase() === voterIdentifier.toLowerCase()
    );
    if (found) {
      const club = clubs.find(c => c.id === found.clubId);
      return {
        id: found.id,
        name: found.name,
        clubName: club?.shortName || club?.name || '',
        avatar: found.avatar || found.name.slice(0, 2).toUpperCase(),
        isCurrent: false,
      };
    }

    return {
      id: voterIdentifier,
      name: 'Vereinsmitglied',
      clubName: '',
      avatar: 'VM',
      isCurrent: false,
    };
  };

  const handleImageFiles = async (
    files: FileList | null,
    target: 'create' | 'edit'
  ) => {
    if (!files || files.length === 0) return;
    const currentList = target === 'create' ? newImages : editImages;
    const setError = target === 'create' ? setFormError : setEditError;
    const setList = target === 'create' ? setNewImages : setEditImages;

    setError(null);
    const remaining = MAX_OZM_FORUM_IMAGES - currentList.length;
    if (remaining <= 0) {
      setError(`Es können maximal ${MAX_OZM_FORUM_IMAGES} Bilder pro Thema angehängt werden.`);
      return;
    }

    const imageFiles = Array.from(files)
      .filter(f => f.type.startsWith('image/'))
      .slice(0, remaining);

    if (imageFiles.length === 0) {
      setError('Bitte wähle gültige Bilddateien (JPG, PNG, WebP) aus.');
      return;
    }

    setIsProcessingImages(true);
    try {
      const compressed: string[] = [];
      for (const file of imageFiles) {
        const dataUrl = await compressImageFileToDataUrl(file, 1280, 220_000);
        compressed.push(dataUrl);
      }
      setList(prev => [...prev, ...compressed].slice(0, MAX_OZM_FORUM_IMAGES));
    } catch {
      setError('Ein Bild konnte nicht verarbeitet werden. Bitte versuche ein anderes Bild.');
    } finally {
      setIsProcessingImages(false);
    }
  };

  const handleCreatePost = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const validation = validateOzmPostInput({
      title: newTitle,
      content: newContent,
      includePoll,
      pollQuestion,
      pollOptions,
    });
    if (!validation.valid) {
      setFormError(validation.error || 'Bitte prüfe deine Eingaben.');
      return;
    }

    let pollData = undefined;
    if (includePoll && pollQuestion.trim()) {
      const validOptions = pollOptions.map(o => o.trim()).filter(Boolean);
      if (validOptions.length >= 2) {
        pollData = {
          question: pollQuestion.trim(),
          allowMultiple: pollAllowMultiple,
          options: validOptions.map((opt, idx) => ({
            id: `opt-${Date.now()}-${idx}`,
            text: opt,
            votes: [],
          })),
        };
      }
    }

    const newPost: OzmForumPost = {
      id: `ozmpost-${Date.now()}`,
      title: newTitle.trim(),
      content: newContent.trim(),
      category: newCategory,
      authorId: currentUser.id,
      authorName: currentUser.name,
      authorClubId: currentUser.clubId || '',
      createdAt: new Date().toISOString(),
      images: newImages.length > 0 ? newImages : undefined,
      upvotes: [],
      ratings: [],
      poll: pollData,
      comments: [],
    };

    onAddPost(newPost);
    setNewTitle('');
    setNewContent('');
    setNewCategory('Allgemein');
    setNewImages([]);
    setIncludePoll(false);
    setPollQuestion('');
    setPollOptions(['Option 1', 'Option 2']);
    setPollAllowMultiple(false);
    setIsCreateModalOpen(false);
  };

  const handleOpenEdit = (post: OzmForumPost) => {
    setEditingPost(post);
    setEditTitle(post.title);
    setEditContent(post.content);
    setEditCategory(post.category);
    setEditImages(post.images || []);
    setEditError(null);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPost) return;
    if (!editTitle.trim() || !editContent.trim()) {
      setEditError('Titel und Inhalt dürfen nicht leer sein.');
      return;
    }

    onEditPost(editingPost.id, {
      title: editTitle.trim(),
      content: editContent.trim(),
      category: editCategory,
      images: editImages,
    });
    setEditingPost(null);
  };

  const handleCommentSubmit = (postId: string) => {
    const text = commentInputs[postId]?.trim();
    if (!text) return;
    onAddComment(postId, text);
    setCommentInputs(prev => ({ ...prev, [postId]: '' }));
  };

  const filteredPosts = posts.filter(post => {
    const matchesCategory = selectedCategory === 'Alle' || post.category === selectedCategory;
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      post.title.toLowerCase().includes(q) ||
      post.content.toLowerCase().includes(q) ||
      post.authorName.toLowerCase().includes(q);
    return matchesCategory && matchesSearch;
  });

  return (
    <div className="space-y-5">
      {/* Search + Create Action */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Oberzugmarschall-Forum durchsuchen..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
          />
        </div>

        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setIsCreateModalOpen(true);
          }}
          className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Neues Thema anlegen</span>
        </button>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 pb-1 text-xs">
        {categories.map(cat => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`px-3 py-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              selectedCategory === cat
                ? 'bg-slate-900 dark:bg-red-700 text-white'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Posts Feed */}
      <div className="space-y-4">
        {filteredPosts.length === 0 ? (
          <div className="text-center py-12 px-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
            <MessageSquare className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
            <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
              Noch keine Themen im Bereich Oberzugmarschall
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
              Starte ein neues Thema mit Fotos, Fragen zur Zugstrecke oder einer Abstimmung für die Vereine.
            </p>
          </div>
        ) : (
          filteredPosts.map(post => {
            const authorClub = clubs.find(c => c.id === post.authorClubId);
            const authorUser = users.find(u => u.id === post.authorId);
            const { average: ratingAvg, count: ratingCount, userRating } = calculatePostRating(
              post.ratings || [],
              currentUser.id
            );
            const hasUpvoted = (post.upvotes || []).includes(currentUser.id);
            const isCommentsExpanded = expandedCommentsPostId === post.id;
            const canModify = post.authorId === currentUser.id || isPraesidium;

            return (
              <article
                key={post.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 space-y-4"
              >
                {/* Card Header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <MemberClubLogos club={authorClub} user={authorUser} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {post.authorName}
                        </span>
                        {authorClub && (
                          <>
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            <span className="text-xs font-medium text-red-700 dark:text-red-400">
                              {authorClub.shortName || authorClub.name}
                            </span>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex-wrap">
                        <Clock className="w-3 h-3 shrink-0" />
                        <span>
                          {new Date(post.createdAt).toLocaleDateString('de-DE', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <span>·</span>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          {post.category}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 px-2.5 py-1 rounded-lg text-xs font-semibold text-amber-900 dark:text-amber-300">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                      <span className="tabular-nums">{ratingAvg > 0 ? ratingAvg : '—'}</span>
                      <span className="text-amber-700 dark:text-amber-400 font-normal text-[11px]">
                        ({ratingCount})
                      </span>
                    </div>

                    {canModify && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(post)}
                          className="min-h-[34px] px-2.5 py-1 text-slate-600 dark:text-slate-300 hover:text-sky-700 dark:hover:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center gap-1 text-xs font-medium cursor-pointer"
                          title="Thema bearbeiten"
                        >
                          <Edit2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                          <span className="hidden sm:inline">Bearbeiten</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmPostId(post.id)}
                          className="min-h-[34px] px-2.5 py-1 text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center gap-1 text-xs font-medium cursor-pointer"
                          title="Thema löschen"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                          <span className="hidden sm:inline">Löschen</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Title & Content */}
                <div className="space-y-2">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {post.title}
                  </h3>
                  <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                    <LinkifiedText text={post.content} />
                  </p>
                </div>

                {/* Attached Images Gallery */}
                {post.images && post.images.length > 0 && (
                  <div
                    className={`grid gap-2.5 ${
                      post.images.length === 1
                        ? 'grid-cols-1 max-w-xl'
                        : post.images.length === 2
                        ? 'grid-cols-1 sm:grid-cols-2'
                        : 'grid-cols-2 sm:grid-cols-3'
                    }`}
                  >
                    {post.images.map((imgSrc, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setLightboxImage(imgSrc)}
                        className="group relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 aspect-[4/3] cursor-pointer focus:outline-none focus:ring-2 focus:ring-red-600"
                        title="Bild vergrößern"
                      >
                        <img
                          src={imgSrc}
                          alt={`${post.title} – Bild ${idx + 1}`}
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                        />
                        <span className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-slate-900/70 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                          <ZoomIn className="w-4 h-4" />
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Poll Section */}
                {post.poll && (
                  <div className="p-4 rounded-xl border border-sky-200/80 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/30 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 text-xs font-bold text-sky-950 dark:text-sky-200">
                        <BarChart2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                        <span>Abstimmung: {post.poll.question}</span>
                      </div>
                      {post.poll.allowMultiple && (
                        <span className="text-[11px] font-medium text-sky-700 dark:text-sky-400">
                          Mehrfachauswahl möglich
                        </span>
                      )}
                    </div>

                    {(() => {
                      const pollResults = calculatePollResults(post.poll);
                      const hasVotedAny = post.poll.options.some(opt =>
                        opt.votes.includes(currentUser.id)
                      );

                      return (
                        <div className="space-y-2.5">
                          {pollResults.options.map(opt => {
                            const isUserChoice = opt.votes.includes(currentUser.id);
                            const optionKey = `${post.id}-${opt.id}`;
                            const isExpanded = Boolean(expandedOptionVoters[optionKey]);

                            return (
                              <div key={opt.id} className="space-y-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onVotePoll(post.id, opt.id);
                                    setExpandedOptionVoters(prev => ({
                                      ...prev,
                                      [optionKey]: true,
                                    }));
                                  }}
                                  className={`w-full text-left p-2.5 rounded-lg border transition-all relative overflow-hidden group cursor-pointer ${
                                    isUserChoice
                                      ? 'border-sky-500 bg-white dark:bg-slate-900 ring-1 ring-sky-500 font-semibold'
                                      : 'border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/80 hover:border-sky-300'
                                  }`}
                                >
                                  <div
                                    className={`absolute left-0 top-0 bottom-0 opacity-15 transition-all duration-500 ${
                                      isUserChoice ? 'bg-sky-600' : 'bg-slate-500'
                                    }`}
                                    style={{ width: `${opt.percentage}%` }}
                                  />
                                  <div className="relative flex items-center justify-between text-xs text-slate-900 dark:text-slate-100">
                                    <span className="flex items-center gap-2">
                                      {isUserChoice ? (
                                        <CheckCircle2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                                      ) : (
                                        <span className="w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 shrink-0" />
                                      )}
                                      <span>{opt.text}</span>
                                    </span>
                                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 text-[11px] ml-2 shrink-0">
                                      {opt.percentage}% ({opt.count}{' '}
                                      {opt.count === 1 ? 'Stimme' : 'Stimmen'})
                                    </span>
                                  </div>
                                </button>

                                {opt.votes.length > 0 && (
                                  <div className="ml-1 pl-3 pr-2 py-1.5 border-l-2 border-sky-400 bg-white/95 dark:bg-slate-900/90 rounded-r-lg border border-slate-200/80 dark:border-slate-700/80 space-y-1.5">
                                    <div className="flex items-center justify-between text-[11px] text-sky-950 dark:text-sky-200 font-semibold">
                                      <span className="flex items-center gap-1.5">
                                        <Users className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                                        <span>Abgestimmt ({opt.votes.length}):</span>
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedOptionVoters(prev => ({
                                            ...prev,
                                            [optionKey]: !prev[optionKey],
                                          }))
                                        }
                                        className="text-[11px] text-sky-700 dark:text-sky-400 hover:underline font-medium flex items-center gap-0.5 cursor-pointer"
                                      >
                                        {isExpanded ? (
                                          <>
                                            <span>Ausblenden</span>
                                            <ChevronUp className="w-3 h-3" />
                                          </>
                                        ) : (
                                          <>
                                            <span>Namen anzeigen</span>
                                            <ChevronDown className="w-3 h-3" />
                                          </>
                                        )}
                                      </button>
                                    </div>
                                    {isExpanded && (
                                      <div className="flex flex-wrap gap-1.5 pt-0.5 text-xs text-slate-700 dark:text-slate-300">
                                        {opt.votes.map(voterId => {
                                          const voter = getVoterInfo(voterId);
                                          return (
                                            <span
                                              key={voterId}
                                              className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]"
                                            >
                                              {voter.name}
                                              {voter.clubName ? ` · ${voter.clubName}` : ''}
                                            </span>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex justify-between pt-1">
                            <span>
                              Gesamt: {pollResults.totalVotes}{' '}
                              {pollResults.totalVotes === 1 ? 'Stimme' : 'Stimmen'}
                            </span>
                            <span>
                              {hasVotedAny
                                ? 'Stimme erfasst (durch erneuten Klick änderbar)'
                                : 'Klicke auf eine Option zum Abstimmen'}
                            </span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Rating, Upvote & Comments Controls */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 dark:text-slate-400 font-medium mr-1">
                      Bewerten:
                    </span>
                    <div className="flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map(star => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => onRatePost(post.id, star)}
                          className="p-1 text-slate-300 dark:text-slate-600 hover:text-amber-400 transition-colors cursor-pointer"
                          title={`${star} von 5 Sternen`}
                          aria-label={`${star} Sterne vergeben`}
                        >
                          <Star
                            className={`w-4 h-4 ${
                              userRating && userRating >= star
                                ? 'fill-amber-400 text-amber-500'
                                : 'hover:fill-amber-200'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onUpvotePost(post.id)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg border font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                        hasUpvoted
                          ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                      }`}
                    >
                      <ThumbsUp className={`w-3.5 h-3.5 ${hasUpvoted ? 'fill-sky-600' : ''}`} />
                      <span className="font-mono tabular-nums">{(post.upvotes || []).length}</span>
                      <span>Hilfreich</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCommentsPostId(isCommentsExpanded ? null : post.id)
                      }
                      className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>{(post.comments || []).length} Kommentare</span>
                    </button>
                  </div>
                </div>

                {/* Comments Thread */}
                {isCommentsExpanded && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-950/50 p-4 rounded-xl">
                    <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Kommentare & Rückfragen ({(post.comments || []).length})
                    </h4>

                    {(post.comments || []).length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                        Noch keine Kommentare. Schreibe die erste Antwort!
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {post.comments.map(comm => {
                          const commClub = clubs.find(c => c.id === comm.authorClubId);
                          const commUser = users.find(u => u.id === comm.authorId);
                          const canDeleteComment = comm.authorId === currentUser.id || isPraesidium;
                          return (
                            <div
                              key={comm.id}
                              className="bg-white dark:bg-slate-900 p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2 min-w-0">
                                  <MemberClubLogos club={commClub} user={commUser} size="xs" />
                                  <span className="font-bold text-slate-900 dark:text-white truncate">
                                    {comm.authorName}
                                  </span>
                                  {commClub && (
                                    <span className="text-slate-400 dark:text-slate-500 text-[11px] truncate">
                                      ({commClub.shortName || commClub.name})
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-[10px] text-slate-400">
                                    {new Date(comm.createdAt).toLocaleDateString('de-DE', {
                                      day: '2-digit',
                                      month: '2-digit',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                  {canDeleteComment && (
                                    <button
                                      type="button"
                                      onClick={() => onDeleteComment(post.id, comm.id)}
                                      className="text-slate-400 hover:text-rose-600 p-0.5 cursor-pointer"
                                      title="Kommentar löschen"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                              <p className="text-xs text-slate-700 dark:text-slate-300 pl-6 leading-relaxed whitespace-pre-line">
                                <LinkifiedText text={comm.content} />
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        placeholder="Antwort oder Rückfrage schreiben..."
                        value={commentInputs[post.id] || ''}
                        onChange={e =>
                          setCommentInputs(prev => ({ ...prev, [post.id]: e.target.value }))
                        }
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCommentSubmit(post.id);
                          }
                        }}
                        className="flex-1 text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                      />
                      <button
                        type="button"
                        onClick={() => handleCommentSubmit(post.id)}
                        className="min-h-[36px] px-3 py-2 bg-red-700 hover:bg-red-800 text-white rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Senden</span>
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      {/* Create Post Modal */}
      {isCreateModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/60">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-red-700 dark:text-red-400" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Neues Thema anlegen (Oberzugmarschall)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg cursor-pointer"
                aria-label="Schließen"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreatePost} className="p-6 overflow-y-auto space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Kategorie *
                </label>
                <select
                  value={newCategory}
                  onChange={e => setNewCategory(e.target.value as OzmForumCategory)}
                  className="w-full text-sm px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20"
                >
                  {OZM_FORUM_CATEGORIES.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Titel des Themas *
                </label>
                <input
                  type="text"
                  required
                  placeholder="z.B. Aufstellungsplan oder Zugweg-Änderung"
                  value={newTitle}
                  onChange={e => setNewTitle(e.target.value)}
                  className="w-full text-sm px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Inhalt & Beschreibung *
                </label>
                <textarea
                  required
                  rows={4}
                  placeholder="Beschreibe dein Thema, Hinweise zur Zugaufstellung oder Fragen an die Vereine..."
                  value={newContent}
                  onChange={e => setNewContent(e.target.value)}
                  className="w-full text-sm px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20"
                />
              </div>

              {/* Image Upload / Dropzone */}
              <div className="space-y-2 pt-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Bilder einpflegen (optional, max. {MAX_OZM_FORUM_IMAGES} Fotos)
                </label>
                <div
                  onDragOver={e => {
                    e.preventDefault();
                    setIsDraggingImage(true);
                  }}
                  onDragLeave={() => setIsDraggingImage(false)}
                  onDrop={e => {
                    e.preventDefault();
                    setIsDraggingImage(false);
                    void handleImageFiles(e.dataTransfer.files, 'create');
                  }}
                  onClick={() => createImageInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors ${
                    isDraggingImage
                      ? 'border-red-500 bg-red-50/70 dark:bg-red-950/30'
                      : 'border-slate-300 dark:border-slate-700 hover:border-red-400 bg-slate-50/60 dark:bg-slate-950/40'
                  }`}
                >
                  <input
                    ref={createImageInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={e => {
                      void handleImageFiles(e.target.files, 'create');
                      e.target.value = '';
                    }}
                  />
                  {isProcessingImages ? (
                    <div className="flex items-center justify-center gap-2 text-xs text-slate-600 dark:text-slate-300 py-1">
                      <Loader2 className="w-4 h-4 animate-spin text-red-600" />
                      <span>Bilder werden optimiert...</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-xs text-slate-600 dark:text-slate-400">
                      <ImagePlus className="w-5 h-5 text-red-700 dark:text-red-400" />
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        Bilder hierher ziehen oder auswählen
                      </span>
                      <span className="text-[11px]">
                        JPG, PNG oder WebP (werden automatisch fürs Web optimiert)
                      </span>
                    </div>
                  )}
                </div>

                {newImages.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                    {newImages.map((img, idx) => (
                      <div
                        key={idx}
                        className="relative rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 aspect-square bg-slate-100 dark:bg-slate-800"
                      >
                        <img src={img} alt={`Vorschau ${idx + 1}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() =>
                            setNewImages(prev => prev.filter((_, i) => i !== idx))
                          }
                          className="absolute top-1 right-1 p-1 rounded-full bg-slate-900/75 text-white hover:bg-rose-600 cursor-pointer"
                          title="Bild entfernen"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Poll Toggle */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includePoll}
                    onChange={e => setIncludePoll(e.target.checked)}
                    className="rounded text-red-700 w-4 h-4"
                  />
                  <span>Interaktive Abstimmung hinzufügen</span>
                </label>
              </div>

              {includePoll && (
                <div className="p-4 bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 rounded-xl space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-sky-900 dark:text-sky-200 mb-1">
                      Abstimmungs-Frage *
                    </label>
                    <input
                      type="text"
                      required={includePoll}
                      placeholder="z.B. Welche Aufstellungszeit passt besser?"
                      value={pollQuestion}
                      onChange={e => setPollQuestion(e.target.value)}
                      className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-xs font-medium text-sky-900 dark:text-sky-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pollAllowMultiple}
                      onChange={e => setPollAllowMultiple(e.target.checked)}
                      className="rounded text-sky-600 w-4 h-4"
                    />
                    <span>Mehrfachauswahl erlauben</span>
                  </label>

                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-sky-900 dark:text-sky-200">
                      Antwort-Optionen (mind. 2)
                    </label>
                    {pollOptions.map((opt, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          required
                          value={opt}
                          onChange={e => {
                            const updated = [...pollOptions];
                            updated[idx] = e.target.value;
                            setPollOptions(updated);
                          }}
                          className="flex-1 text-xs px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                        {pollOptions.length > 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              setPollOptions(pollOptions.filter((_, i) => i !== idx))
                            }
                            className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                            title="Option entfernen"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    {pollOptions.length < 6 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPollOptions([...pollOptions, `Option ${pollOptions.length + 1}`])
                        }
                        className="text-xs text-sky-700 dark:text-sky-400 hover:underline font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Weitere Option hinzufügen</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={isProcessingImages}
                  className="px-5 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
                >
                  Thema veröffentlichen
                </button>
              </div>
            </form>
          </div>
        </div>,
          document.body
        )}

      {/* Edit Post Modal */}
      {editingPost &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/60">
              <div className="flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-sky-600" />
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                  Thema bearbeiten
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingPost(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-6 overflow-y-auto space-y-4">
              {editError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs">
                  {editError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Kategorie
                </label>
                <select
                  value={editCategory}
                  onChange={e => setEditCategory(e.target.value as OzmForumCategory)}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  {OZM_FORUM_CATEGORIES.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Titel *
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={e => setEditTitle(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Inhalt *
                </label>
                <textarea
                  required
                  rows={5}
                  value={editContent}
                  onChange={e => setEditContent(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Bilder ({editImages.length}/{MAX_OZM_FORUM_IMAGES})
                  </label>
                  {editImages.length < MAX_OZM_FORUM_IMAGES && (
                    <button
                      type="button"
                      onClick={() => editImageInputRef.current?.click()}
                      className="text-xs font-semibold text-red-700 dark:text-red-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                      <span>Bild hinzufügen</span>
                    </button>
                  )}
                  <input
                    ref={editImageInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={e => {
                      void handleImageFiles(e.target.files, 'edit');
                      e.target.value = '';
                    }}
                  />
                </div>
                {editImages.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {editImages.map((img, idx) => (
                      <div
                        key={idx}
                        className="relative rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 aspect-square"
                      >
                        <img src={img} alt={`Bild ${idx + 1}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() =>
                            setEditImages(prev => prev.filter((_, i) => i !== idx))
                          }
                          className="absolute top-1 right-1 p-1 rounded-full bg-slate-900/75 text-white hover:bg-rose-600 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingPost(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg shadow-xs cursor-pointer"
                >
                  Änderungen speichern
                </button>
              </div>
            </form>
          </div>
        </div>,
          document.body
        )}

      {/* Delete Confirm Modal */}
      {deleteConfirmPostId &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-50 dark:bg-rose-950/60 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-rose-600 dark:text-rose-400" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                  Thema wirklich löschen?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Diese Aktion kann nicht rückgängig gemacht werden.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDeleteConfirmPostId(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Abbrechen
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeletePost(deleteConfirmPostId);
                  setDeleteConfirmPostId(null);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-xs cursor-pointer"
              >
                Endgültig löschen
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}

      {/* Image Lightbox */}
      {lightboxImage &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-slate-950/90 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setLightboxImage(null)}
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="absolute top-4 right-4 p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              aria-label="Bild schließen"
            >
              <X className="w-6 h-6" />
            </button>
            <img
              src={lightboxImage}
              alt="Vergrößerte Ansicht"
              onClick={e => e.stopPropagation()}
              className="max-w-full max-h-[88vh] object-contain rounded-xl shadow-2xl bg-white"
            />
          </div>,
          document.body
        )}
    </div>
  );
};
