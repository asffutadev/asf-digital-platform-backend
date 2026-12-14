export interface MemberIdentity {
  firstName: string | null;
  lastName: string | null;
  gender: "Male" | "Female" | null;
}

export interface AuthenticatedUser extends Pick<MemberIdentity, "firstName" | "lastName"> {
  id: string;
  email: string;
  name: string;
  department: string | null;
  departmentId: string | null;
  gender: string | null;
  academicLevel: string;
  accountStatus: string;
  mustChangePassword: boolean;
  roles: string[];
}