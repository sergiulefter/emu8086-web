org 100h
; instruction names as labels; WAIT is also a free variable and procedure name
wait: mov ah, 0
in al, 7
jz wait
jmp wait
loop wait
mov bx, offset wait
mov ax, wait
nop: mov ax, 1
jmp nop
nop
loop: mov ax, 1
loop loop
add: add ax, 1
jmp add
test: mov ax, 1
hlt: mov bx, 1
lock: mov cx, 1
rep: mov dx, 1
int: mov si, 1
jmp test
jmp hlt
jmp lock
jmp rep
jmp int
ret
