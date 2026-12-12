import React, { useState } from 'react';
import {
  Flag,
  MessageSquare,
  Package,
  ClipboardCheck,
  FolderOpen,
} from 'lucide-react';
import { UserProfile, Club } from '../utils/clubLogic';
import {
  OzmForumPost,
  OzmForumCategory,
  WurfmaterialCatalog,
  TuevAppointment,
  TuevSlotFile,
  OberzugmarschallFile,
} from '../utils/oberzugmarschallLogic';
import { OzmForumTab } from './oberzugmarschall/OzmForumTab';
import { OzmWurfmaterialTab } from './oberzugmarschall/OzmWurfmaterialTab';
import { OzmTuevTab } from './oberzugmarschall/OzmTuevTab';
import { OzmDateienTab } from './oberzugmarschall/OzmDateienTab';

export type OberzugmarschallSubTab = 'forum' | 'wurfmaterial' | 'tuev' | 'dateien';

interface OberzugmarschallViewProps {
  currentUser: UserProfile;
  users: UserProfile[];
  clubs: Club[];
  forumPosts: OzmForumPost[];
  wurfmaterialCatalogs: WurfmaterialCatalog[];
  tuevAppointments: TuevAppointment[];
  tuevSlotFiles: TuevSlotFile[];
  ozmFiles: OberzugmarschallFile[];
  onAddForumPost: (post: OzmForumPost) => void;
  onEditForumPost: (
    postId: string,
    updated: {
      title: string;
      content: string;
      category: OzmForumCategory;
      images?: string[];
    }
  ) => void;
  onDeleteForumPost: (postId: string) => void;
  onRateForumPost: (postId: string, score: number) => void;
  onUpvoteForumPost: (postId: string) => void;
  onVoteForumPoll: (postId: string, optionId: string) => void;
  onAddForumComment: (postId: string, content: string) => void;
  onDeleteForumComment: (postId: string, commentId: string) => void;
  onAddWurfmaterialCatalog: (catalog: WurfmaterialCatalog) => Promise<void> | void;
  onDeleteWurfmaterialCatalog: (catalogId: string) => void;
  onSaveTuevAppointment: (appointment: TuevAppointment) => void;
  onDeleteTuevAppointment: (appointmentId: string) => void;
  onSaveTuevSlotFile: (file: TuevSlotFile) => Promise<void> | void;
  onDeleteTuevSlotFile: (fileId: string) => void;
  onSaveOzmFile: (file: OberzugmarschallFile) => Promise<void> | void;
  onDeleteOzmFile: (fileId: string) => void;
}

export const OberzugmarschallView: React.FC<OberzugmarschallViewProps> = ({
  currentUser,
  users,
  clubs,
  forumPosts,
  wurfmaterialCatalogs,
  tuevAppointments,
  tuevSlotFiles,
  ozmFiles,
  onAddForumPost,
  onEditForumPost,
  onDeleteForumPost,
  onRateForumPost,
  onUpvoteForumPost,
  onVoteForumPoll,
  onAddForumComment,
  onDeleteForumComment,
  onAddWurfmaterialCatalog,
  onDeleteWurfmaterialCatalog,
  onSaveTuevAppointment,
  onDeleteTuevAppointment,
  onSaveTuevSlotFile,
  onDeleteTuevSlotFile,
  onSaveOzmFile,
  onDeleteOzmFile,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<OberzugmarschallSubTab>('forum');

  const subTabs: Array<{
    id: OberzugmarschallSubTab;
    label: string;
    icon: React.ReactNode;
    count: number;
  }> = [
    {
      id: 'forum',
      label: 'Forum',
      icon: <MessageSquare className="w-4 h-4" />,
      count: forumPosts.length,
    },
    {
      id: 'wurfmaterial',
      label: 'Wurfmaterial',
      icon: <Package className="w-4 h-4" />,
      count: wurfmaterialCatalogs.length,
    },
    {
      id: 'tuev',
      label: 'TÜV Termine',
      icon: <ClipboardCheck className="w-4 h-4" />,
      count: tuevAppointments.length,
    },
    {
      id: 'dateien',
      label: 'Dateien',
      icon: <FolderOpen className="w-4 h-4" />,
      count: ozmFiles.length,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="p-2 bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-400 rounded-xl">
                <Flag className="w-5 h-5" />
              </span>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Oberzugmarschall
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-2xl leading-relaxed">
              Zentrale Anlaufstelle für Zugmarschälle und Vereine: Themen & Abstimmungen mit Fotos, Wurfmaterial-Kataloge, TÜV-Wagenabnahme-Slots sowie wichtige Dokumente.
            </p>
          </div>
        </div>

        {/* 4 Sub-Tabs: Forum, Wurfmaterial, TÜV Termine, Dateien */}
        <div
          className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none border-t border-slate-100 dark:border-slate-800 pt-3"
          role="tablist"
          aria-label="Oberzugmarschall Bereiche"
        >
          {subTabs.map(tab => {
            const isActive = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveSubTab(tab.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-2 transition-colors cursor-pointer border ${
                  isActive
                    ? 'bg-red-700 text-white border-red-700 shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Sub-Tab Content */}
      {activeSubTab === 'forum' && (
        <OzmForumTab
          posts={forumPosts}
          currentUser={currentUser}
          users={users}
          clubs={clubs}
          onAddPost={onAddForumPost}
          onEditPost={onEditForumPost}
          onDeletePost={onDeleteForumPost}
          onRatePost={onRateForumPost}
          onUpvotePost={onUpvoteForumPost}
          onVotePoll={onVoteForumPoll}
          onAddComment={onAddForumComment}
          onDeleteComment={onDeleteForumComment}
        />
      )}

      {activeSubTab === 'wurfmaterial' && (
        <OzmWurfmaterialTab
          catalogs={wurfmaterialCatalogs}
          currentUser={currentUser}
          onAddCatalog={onAddWurfmaterialCatalog}
          onDeleteCatalog={onDeleteWurfmaterialCatalog}
        />
      )}

      {activeSubTab === 'tuev' && (
        <OzmTuevTab
          appointments={tuevAppointments}
          tuevSlotFiles={tuevSlotFiles}
          currentUser={currentUser}
          clubs={clubs}
          onSaveAppointment={onSaveTuevAppointment}
          onDeleteAppointment={onDeleteTuevAppointment}
          onSaveSlotFile={onSaveTuevSlotFile}
          onDeleteSlotFile={onDeleteTuevSlotFile}
        />
      )}

      {activeSubTab === 'dateien' && (
        <OzmDateienTab
          files={ozmFiles}
          currentUser={currentUser}
          clubs={clubs}
          onSaveFile={onSaveOzmFile}
          onDeleteFile={onDeleteOzmFile}
        />
      )}
    </div>
  );
};
