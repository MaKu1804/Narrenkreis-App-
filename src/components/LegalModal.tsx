import React, { useState } from 'react';
import { X, ShieldCheck, FileText } from 'lucide-react';
import { PRIVACY_POLICY_SECTIONS, PRIVACY_POLICY_STAND } from '../data/privacyPolicy';

interface LegalModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'impressum' | 'datenschutz';
}

export const LegalModal: React.FC<LegalModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'impressum'
}) => {
  const [activeTab, setActiveTab] = useState<'impressum' | 'datenschutz'>(initialTab);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header with Tab switcher */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('impressum')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'impressum'
                  ? 'bg-red-700 text-white shadow-2xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Impressum</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('datenschutz')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'datenschutz'
                  ? 'bg-red-700 text-white shadow-2xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Datenschutzerklärung</span>
            </button>
          </div>

          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-white transition-colors cursor-pointer"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content body */}
        <div className="p-6 sm:p-8 overflow-y-auto space-y-6 text-sm text-slate-700 leading-relaxed">
          {activeTab === 'impressum' ? (
            <div className="space-y-5">
              <div>
                <h3 className="text-xl font-bold text-slate-900 mb-1">Impressum</h3>
                <p className="text-xs text-slate-500">Angaben gemäß § 5 DDG</p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                <div className="font-bold text-slate-900 text-base">Narrenkreis Bruchsal</div>
                <div className="text-slate-600">Interessensgemeinschaft in Sachen Fasnacht</div>
                <div className="text-slate-600">c/o Lars Dettweiler</div>
                <div className="text-slate-600">Sandäckerweg 2</div>
                <div className="text-slate-600">76646 Bruchsal</div>
              </div>

              <div className="space-y-1">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Vertreten durch:</h4>
                <p className="font-semibold text-slate-900">Lars Dettweiler</p>
              </div>

              <div className="space-y-1">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Kontakt:</h4>
                <div className="space-y-0.5">
                  <p>Telefon: <a href="tel:+491755212337" className="text-sky-700 hover:underline font-mono">+49 175 5212337</a></p>
                  <p>E-Mail: <a href="mailto:Larsdettweiler@web.de" className="text-sky-700 hover:underline font-mono">Larsdettweiler@web.de</a></p>
                  <p>Website: <span className="font-mono text-slate-800">narrenkreis-bruchsal.de</span></p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-1">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV:</h4>
                <p className="font-semibold text-slate-900">Martin Kuntzsch</p>
                <p className="text-slate-600">St.Leoner Straße 25</p>
                <p className="text-slate-600">68753 Waghäusel</p>
              </div>

            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <h3 className="text-xl font-bold text-slate-900 mb-1">Datenschutzerklärung</h3>
                <p className="text-xs text-slate-500">Informationen zur Verarbeitung personenbezogener Daten</p>
              </div>

              {PRIVACY_POLICY_SECTIONS.map((section, sectionIndex) => (
                <div
                  key={section.title}
                  className={`space-y-3 ${sectionIndex > 0 ? 'pt-3 border-t border-slate-100' : ''}`}
                >
                  <h4 className="text-sm font-bold text-slate-900">{section.title}</h4>
                  <div className="space-y-2.5 text-xs text-slate-600">
                    {section.blocks.map((block, blockIndex) => (
                      <div key={blockIndex} className="space-y-2">
                        {block.heading && (
                          <p className="font-semibold text-slate-800 pt-1">{block.heading}</p>
                        )}
                        {block.paragraphs?.map((paragraph, paragraphIndex) => (
                          <p key={paragraphIndex}>{paragraph}</p>
                        ))}
                        {block.list && (
                          <ul className="list-disc pl-5 space-y-1 text-slate-700">
                            {block.list.map((item, itemIndex) => (
                              <li key={itemIndex}>{item}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              <p className="pt-3 border-t border-slate-100 text-[11px] text-slate-500">
                Stand: {PRIVACY_POLICY_STAND}
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
          <span className="text-xs text-slate-500">Narrenkreis Bruchsal · designed by Martin Kuntzsch</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
};
