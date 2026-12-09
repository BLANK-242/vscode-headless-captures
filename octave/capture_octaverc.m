% Octave start-up file for terminal screenshots (capture.sh --octave sets OCTAVE_VERSION_INITFILE to it).
% Figures stay invisible and print() is replaced by a no-op, so no window opens on the desktop.
% Make the figures with a normal run of the scripts; the printed values are the same.
warning('off', 'Octave:shadowed-function');   % our print.m shadows the built-in one on purpose
stub = getenv('TPCAP_OCTAVE_STUB');
if ~isempty(stub)
  addpath(stub);
end
set(0, 'defaultfigurevisible', 'off');
warning('off', 'Octave:fltk-graphics');
