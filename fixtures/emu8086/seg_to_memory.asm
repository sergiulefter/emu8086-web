org 100h
jmp st1
var dw ?
dv dd ?
pp proc
ret
pp endp
st1:
mov var, seg pp
mov var, seg var
mov w. var, seg pp
mov word ptr [bx], seg pp
mov [bx], seg pp
mov var[si], seg pp
mov es:[di], seg pp
mov dv, seg pp
mov ax, seg pp
mov dx, seg var
ret
