// Sessão atual compartilhada entre os módulos da Interface (quem está logado).
export const session = {
  /** { email, name, avatar } ou null */
  user: null,
  get email() { return this.user?.email || ''; },
};
