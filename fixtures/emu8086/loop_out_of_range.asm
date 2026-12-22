org 100h
mov cx, 3
b1:
inc ax
db 200 dup(90h)
loop b1
loop f1
loop short f1
near1: loop near1
db 200 dup(90h)
f1: ret
